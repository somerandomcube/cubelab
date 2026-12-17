// Case pictures as SVG, drawn from the state: from the top with the side stickers, or the three faces
// you see. Colours follow your cross colour. Only the stickers that matter for the set are coloured.

import { toCubies, CORNERS, EDGES } from '../smart/cubie.js';
import { ORI } from '../smart/quat.js';
import { holdFor } from '../smart/sets.js';

const HEX = ['#f5f5f2', '#d91c26', '#12ad4f', '#fad91a', '#fc7d0f', '#1a5ce0'], OFF = 'var(--al-off)';
const EDGE_SIDE = new Set([10, 19, 37, 46]);
const pieceAt = new Map(); CORNERS.forEach((c) => c.forEach((i) => pieceAt.set(i, c))); EDGES.forEach((c) => c.forEach((i) => pieceAt.set(i, c)));

/** which stickers to grey out: function (index) → true */
export function dimmer(set, s) {
  if (set === 'f2l') return (i) => { const p = pieceAt.get(i); return p ? p.some((j) => s[j] === 0) : i === 4; };
  if (set === 'oll') return (i) => s[i] !== 0;
  if (set === 'wv') return (i) => { const p = pieceAt.get(i); return p ? p.some((j) => s[j] === 0) && s[i] !== 0 : false; };
  if (set === 'coll') return (i) => EDGE_SIDE.has(i) || ([1, 3, 5, 7].includes(i) && s[i] !== 0);
  return () => false;
}
/** own-frame colour → sticker colour for this hold (an ORI index) */
export const paint = (ori) => { const m = ORI[ori].u2p; return (c) => HEX[m[c]]; };
/** the holds with this cross colour down: four fronts */
export const fronts = (cross) => { const d = ORI[holdFor(cross)].u2p[3]; return ORI.map((o, i) => i).filter((i) => ORI[i].u2p[3] === d); };

const rect = (x, y, w, h, fill, r = 2.2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
export function topSvg(s, { set = 'pll', ori = 0, arrows = false, full = false } = {}) {
  const dim = full ? () => false : dimmer(set, s), col = paint(ori), f = (i) => (dim(i) ? OFF : col(s[i])); let g = '';
  const X = 12, S = 26; // 3 × 26 plus side strips
  g += rect(X - 1, X - 1, 3 * S + 2, 3 * S + 2, 'var(--al-body)', 4);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g += rect(X + c * S + 1, X + r * S + 1, S - 2, S - 2, f(r * 3 + c), 3);
  for (let k = 0; k < 3; k++) {
    g += rect(X + k * S + 2, X + 3 * S + 2, S - 4, 7, f(18 + k)) + rect(X + k * S + 2, 3, S - 4, 7, f(47 - k));
    g += rect(X + 3 * S + 2, X + k * S + 2, 7, S - 4, f(11 - k)) + rect(3, X + k * S + 2, 7, S - 4, f(36 + k));
  }
  if (arrows) g += arrowSvg(s, X, S);
  return `<svg viewBox="0 0 102 102" class="al-pic">${g}</svg>`;
}
function arrowSvg(s, X, S) {
  let c; try { c = toCubies(s); } catch { return ''; }
  const at = (i) => [X + ((i % 3) + 0.5) * S, X + (((i / 3) | 0) + 0.5) * S], moves = [];
  for (let i = 0; i < 4; i++) { if (c.cp[i] !== i && c.cp[i] < 4) moves.push([CORNERS[i][0], CORNERS[c.cp[i]][0]]); if (c.ep[i] !== i && c.ep[i] < 4) moves.push([EDGES[i][0], EDGES[c.ep[i]][0]]); }
  const done = new Set();
  return moves.map(([a, b]) => {
    if (done.has(`${b}>${a}`)) return ''; done.add(`${a}>${b}`);
    const two = moves.some(([p, q]) => p === b && q === a), [x0, y0] = at(a), [x1, y1] = at(b), L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    const p = [x0 + ux * 5, y0 + uy * 5], q = [x1 - ux * 5, y1 - uy * 5], head = (x, y, dx, dy) => `<path d="M${x} ${y}l${-dx * 6 - dy * 3.6} ${-dy * 6 + dx * 3.6}l${dy * 7.2} ${-dx * 7.2}z"/>`;
    return `<g fill="#111" stroke="#111"><path d="M${p[0]} ${p[1]}L${q[0] - ux * 3} ${q[1] - uy * 3}" stroke-width="2.4" fill="none"/>${head(q[0], q[1], ux, uy)}${two ? head(p[0], p[1], -ux, -uy) : ''}</g>`;
  }).join('');
}
export function isoSvg(s, { set = 'f2l', ori = 0, full = false } = {}) {
  const dim = full ? () => false : dimmer(set, s), col = paint(ori), f = (i) => (dim(i) ? OFF : col(s[i]));
  const a = Math.cos(Math.PI / 6), O = [51, 51], U = 14.6, pt = (x, y, z) => [O[0] + (x - z) * a * U, O[1] + (x + z) * 0.5 * U - y * U]; // x right-front, z left-front, y up
  let g = '';
  const quad = (i, p) => { const cx = p.reduce((q, v) => q + v[0], 0) / 4, cy = p.reduce((q, v) => q + v[1], 0) / 4; g += `<path d="M${p.map(([x, y]) => `${(cx + (x - cx) * 0.8).toFixed(1)} ${(cy + (y - cy) * 0.8).toFixed(1)}`).join('L')}Z" fill="${f(i)}" stroke="${f(i)}" stroke-width="1.5" stroke-linejoin="round"/>`; };
  g += `<path d="M51 29.1L88.9 51V94.8L51 116.7L13.1 94.8V51Z" fill="var(--al-body)" stroke="var(--al-body)" stroke-width="3" stroke-linejoin="round"/>`;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    // U: row 0 at the back. F on the left, R on the right.
    quad(r * 3 + c, [pt(c, 0, r), pt(c + 1, 0, r), pt(c + 1, 0, r + 1), pt(c, 0, r + 1)].map(([x, y]) => [x, y - U * 1.5]));
    quad(18 + r * 3 + c, [pt(c, -r, 3), pt(c + 1, -r, 3), pt(c + 1, -r - 1, 3), pt(c, -r - 1, 3)].map(([x, y]) => [x, y - U * 1.5]));
    quad(9 + r * 3 + c, [pt(3, -r, 3 - c), pt(3, -r, 2 - c), pt(3, -r - 1, 2 - c), pt(3, -r - 1, 3 - c)].map(([x, y]) => [x, y - U * 1.5]));
  }
  return `<svg viewBox="9 26 84 94" class="al-pic iso">${g}</svg>`;
}
export const picture = (set, s, o = {}) => (set.view === 'iso' ? isoSvg(s, { set: set.id, ...o }) : topSvg(s, { set: set.id, arrows: set.arrows, ...o }));
