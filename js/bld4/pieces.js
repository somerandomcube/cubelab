// 4x4 pieces: 8 corners, 24 wings, 24 x-centres — names, Speffz lettering, orientation.

import { POS, NRM, FACES, NORMAL, N, faceOf } from './cube.js';
import { SPEFFZ, COLOR_HEX, COLOR_LIST, OPPOSITE, ROTATIONS, faceColors } from '../bld/pieces.js';

export { SPEFFZ, COLOR_HEX, COLOR_LIST, OPPOSITE, ROTATIONS, faceColors };

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Corners: 3 slots clockwise, U/D sticker first. Wings: [left sticker, right sticker] (see
// `handOf`). Centres: one slot each.
export const CORNERS = [];
export const WINGS = [];
export const CENTRES = [];
export const TYPE = new Array(N).fill(''); // 'c' | 'w' | 'x'
export const PIECE = new Array(N).fill(-1);
export const ORI = new Array(N).fill(-1);

// A wing's two stickers are mirror images: holding a sticker's own edge at the top of its
// face, it is either the left or the right one of the two. A wing can never swap hands, so
// one hand is enough to letter all 24. Official Speffz letters the left ones (A = UBl), most
// r2 lists the right ones (A = UBr, so r2 takes U to A just like M2).
export const HAND = new Array(N).fill('');

{
  const groups = new Map();
  for (let i = 0; i < N; i++) {
    const k = POS[i].join(',');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  for (const g of groups.values()) {
    if (g.length === 3) {
      const first = g.find((s) => 'UD'.includes(faceOf(s)));
      const rest = g.filter((s) => s !== first);
      const [a, b] = dot(cross(NRM[first], NRM[rest[0]]), POS[first]) < 0 ? rest : [rest[1], rest[0]];
      CORNERS.push([first, a, b]);
    } else if (g.length === 2) {
      for (const s of g) {
        const o = g.find((x) => x !== s);
        HAND[s] = dot(POS[s], cross(NRM[o], NRM[s])) > 0 ? 'right' : 'left';
      }
      WINGS.push([g.find((s) => HAND[s] === 'left'), g.find((s) => HAND[s] === 'right')]);
    } else CENTRES.push([g[0]]);
  }
  CORNERS.sort((a, b) => a[0] - b[0]);
  WINGS.sort((a, b) => a[0] - b[0]);
  CENTRES.sort((a, b) => a[0] - b[0]);
  for (const [t, list] of [['c', CORNERS], ['w', WINGS], ['x', CENTRES]]) {
    list.forEach((pc, n) => pc.forEach((s, k) => { TYPE[s] = t; PIECE[s] = n; ORI[s] = k; }));
  }
}

const LISTS = { c: CORNERS, w: WINGS, x: CENTRES };
export const piecesOf = (t) => LISTS[t];

// The piece's slots rotated so that `slot` comes first (rigid alignment).
export function aligned(slot) {
  const pc = piecesOf(TYPE[slot])[PIECE[slot]];
  const k = ORI[slot];
  return pc.slice(k).concat(pc.slice(0, k));
}

// the sticker of the same wing with the given hand (other pieces: unchanged)
export const withHand = (slot, hand) =>
  (TYPE[slot] === 'w' ? WINGS[PIECE[slot]][hand === 'left' ? 0 : 1] : slot);

// ---------- names ----------

const ORDER = 'UDFBRL';
const AXES = [['R', 'L'], ['U', 'D'], ['F', 'B']];
// inner-layer letters of a slot, e.g. "r" for UBr, "bl" for Ubl
function innerLetters(slot) {
  const out = [];
  POS[slot].forEach((v, ax) => { if (Math.abs(v) === 1) out.push(AXES[ax][v > 0 ? 0 : 1]); });
  return out.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('').toLowerCase();
}

export function stickerName(slot) {
  const pc = piecesOf(TYPE[slot])[PIECE[slot]];
  const others = pc.filter((s) => s !== slot).map(faceOf).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return faceOf(slot) + others.join('') + innerLetters(slot);
}
// the piece as a whole, by its most natural sticker (U/D first, else F/B)
export function pieceName(slot) {
  const pc = piecesOf(TYPE[slot])[PIECE[slot]];
  const best = pc.find((s) => 'UD'.includes(faceOf(s))) ?? pc.find((s) => 'FB'.includes(faceOf(s))) ?? pc[0];
  return stickerName(best);
}
export const SLOT_BY_NAME = new Map();
for (let i = 0; i < N; i++) SLOT_BY_NAME.set(stickerName(i), i);
export const slotOf = (name) => {
  const s = SLOT_BY_NAME.get(name);
  if (s === undefined) throw new Error('unknown sticker ' + name);
  return s;
};

// ---------- lettering (Speffz order) ----------

// edges of each face clockwise from the top of the net
const FACE_EDGES = { U: 'BRFL', L: 'UFDB', F: 'URDL', R: 'UBDF', B: 'ULDR', D: 'FRBL' };
const wingOrder = (hand) => Object.entries(FACE_EDGES).flatMap(([f, es]) => [...es].map((e) => {
  for (let i = 0; i < N; i++) {
    if (TYPE[i] === 'w' && HAND[i] === hand && faceOf(i) === f && aligned(i)[1] !== undefined && faceOf(aligned(i)[1]) === e) return i;
  }
  throw new Error('wing order');
}));

const CORNER_ORDER = ['UBL', 'UBR', 'UFR', 'UFL', 'LUB', 'LUF', 'LDF', 'LDB', 'FUL', 'FUR', 'FDR', 'FDL',
  'RUF', 'RUB', 'RDB', 'RDF', 'BUR', 'BUL', 'BDL', 'BDR', 'DFL', 'DFR', 'DBR', 'DBL'].map(slotOf);
// centres sit next to the corner with the same letter
const CENTRE_ORDER = ['Ubl', 'Ubr', 'Ufr', 'Ufl', 'Lub', 'Luf', 'Ldf', 'Ldb', 'Ful', 'Fur', 'Fdr', 'Fdl',
  'Ruf', 'Rub', 'Rdb', 'Rdf', 'Bur', 'Bul', 'Bdl', 'Bdr', 'Dfl', 'Dfr', 'Dbr', 'Dbl'].map(slotOf);
const WING_ORDER = { left: wingOrder('left'), right: wingOrder('right') };

// slots in Speffz letter order A..X for a piece type (wings: for the chosen hand)
export const speffzOrder = (t, hand = 'right') => (t === 'c' ? CORNER_ORDER : t === 'x' ? CENTRE_ORDER : WING_ORDER[hand]);

// letters on every lettered slot ('' on the unlettered sticker of each wing)
export function makeLettering(scheme = {}, hand = 'right') {
  const letter = new Array(N).fill('');
  for (const t of ['c', 'w', 'x']) {
    const chars = [...(scheme[t] || SPEFFZ)];
    speffzOrder(t, hand).forEach((slot, i) => { letter[slot] = chars[i]; });
  }
  return letter;
}

export { FACES, NORMAL };
