// Pieces, sticker names, Speffz lettering, colors and whole-cube orientations.

import { POS, NRM, FACES, applyMoves, identity, permOf } from './cube.js';

const faceOfSlot = (i) => FACES[Math.floor(i / 9)];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Corners: 3 slots in clockwise order, U/D sticker first. Edges: U/D (or F/B) sticker first.
export const CORNERS = [];
export const EDGES = [];
export const TYPE = new Array(54).fill('x'); // 'c' | 'e' | 'x' (centre)
export const PIECE = new Array(54).fill(-1);
export const ORI = new Array(54).fill(-1);

{
  const groups = new Map();
  for (let i = 0; i < 54; i++) {
    const k = POS[i].join(',');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  const primary = (slots) => {
    const ud = slots.find((s) => 'UD'.includes(faceOfSlot(s)));
    return ud !== undefined ? ud : slots.find((s) => 'FB'.includes(faceOfSlot(s)));
  };
  // keep a stable, readable order: by the primary sticker's slot number
  const list = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => primary(a) - primary(b));
  for (const g of list) {
    const first = primary(g);
    if (g.length === 3) {
      const p = POS[first];
      const rest = g.filter((s) => s !== first);
      // clockwise seen from outside: cross(n0, n1) · pos < 0 (matches Kociemba URF order)
      const [a, b] = dot(cross(NRM[first], NRM[rest[0]]), p) < 0 ? rest : [rest[1], rest[0]];
      CORNERS.push([first, a, b]);
    } else {
      EDGES.push([first, g.find((s) => s !== first)]);
    }
  }
  CORNERS.forEach((pc, n) => pc.forEach((s, k) => { TYPE[s] = 'c'; PIECE[s] = n; ORI[s] = k; }));
  EDGES.forEach((pc, n) => pc.forEach((s, k) => { TYPE[s] = 'e'; PIECE[s] = n; ORI[s] = k; }));
}

export const piecesOf = (t) => (t === 'c' ? CORNERS : EDGES);
export const sameP = (a, b) => TYPE[a] === TYPE[b] && PIECE[a] === PIECE[b];

// The piece's slots rotated so that `slot` comes first (rigid alignment).
export function aligned(slot) {
  const pc = piecesOf(TYPE[slot])[PIECE[slot]];
  const k = ORI[slot];
  return pc.slice(k).concat(pc.slice(0, k));
}

// ---------- names ----------

const ORDER = 'UDFBRL';
export function stickerName(slot) {
  const pc = piecesOf(TYPE[slot])[PIECE[slot]];
  const others = pc.filter((s) => s !== slot).map(faceOfSlot)
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return faceOfSlot(slot) + others.join('');
}
export function pieceName(slot) {
  const pc = piecesOf(TYPE[slot])[PIECE[slot]];
  return stickerName(pc[0]);
}
export const SLOT_BY_NAME = new Map();
for (let i = 0; i < 54; i++) if (TYPE[i] !== 'x') SLOT_BY_NAME.set(stickerName(i), i);
export const slotOf = (name) => {
  const s = SLOT_BY_NAME.get(name);
  if (s === undefined) throw new Error('unknown sticker ' + name);
  return s;
};

// ---------- lettering (Speffz order) ----------

// Speffz sticker order for letters A..X: U face, L, F, R, B, D — each face clockwise
// starting top-left as seen in the standard net.
export const SPEFFZ_ORDER = {
  c: ['UBL', 'UBR', 'UFR', 'UFL', 'LUB', 'LUF', 'LDF', 'LDB', 'FUL', 'FUR', 'FDR', 'FDL',
    'RUF', 'RUB', 'RDB', 'RDF', 'BUR', 'BUL', 'BDL', 'BDR', 'DFL', 'DFR', 'DBR', 'DBL'].map(slotOf),
  e: ['UB', 'UR', 'UF', 'UL', 'LU', 'LF', 'LD', 'LB', 'FU', 'FR', 'FD', 'FL',
    'RU', 'RB', 'RD', 'RF', 'BU', 'BL', 'BD', 'BR', 'DF', 'DR', 'DB', 'DL'].map(slotOf),
};
export const SPEFFZ = 'ABCDEFGHIJKLMNOPQRSTUVWX';

// scheme: { c: string(24), e: string(24) } in Speffz sticker order
export function makeLettering(scheme = { c: SPEFFZ, e: SPEFFZ }) {
  const letter = new Array(54).fill('');
  for (const t of ['c', 'e']) {
    const chars = [...scheme[t]];
    SPEFFZ_ORDER[t].forEach((slot, i) => { letter[slot] = chars[i]; });
  }
  return letter;
}

// ---------- colors & orientation ----------

export const COLOR_HEX = {
  white: '#f1f5f9', yellow: '#facc15', green: '#22c55e', blue: '#3b82f6', red: '#ef4444', orange: '#fb923c',
};
export const COLOR_LIST = ['white', 'yellow', 'green', 'blue', 'red', 'orange'];
const WCA_FACE_COLOR = { U: 'white', D: 'yellow', F: 'green', B: 'blue', R: 'red', L: 'orange' };
export const OPPOSITE = { white: 'yellow', yellow: 'white', green: 'blue', blue: 'green', red: 'orange', orange: 'red' };

// All 24 orientations, as the shortest rotation sequence reaching each.
export const ROTATIONS = (() => {
  const toks = ['y', "y'", 'y2', 'x', "x'", 'x2', 'z', "z'", 'z2'];
  const seen = new Map();
  let frontier = [[]];
  const keyFor = (seq) => { const p = permOf(seq); return p[4] + ',' + p[22]; };
  seen.set(keyFor([]), []);
  while (frontier.length && seen.size < 24) {
    const next = [];
    for (const seq of frontier) for (const t of toks) {
      const s = [...seq, t];
      const k = keyFor(s);
      if (!seen.has(k)) { seen.set(k, s); next.push(s); }
    }
    frontier = next;
  }
  return [...seen.values()];
})();

// colors of the six faces for a cube held with `top` up and `front` facing you,
// starting from the WCA scheme (white top, green front).
export function faceColors(top, front) {
  for (const rot of ROTATIONS) {
    const st = applyMoves(identity(), rot);
    const col = (slot) => WCA_FACE_COLOR[faceOfSlot(st[slot])];
    if (col(4) === top && col(22) === front) {
      const out = {};
      for (const f of FACES) out[f] = col(FACES.indexOf(f) * 9 + 4);
      return { colors: out, rotation: rot };
    }
  }
  return null; // top/front not adjacent
}
