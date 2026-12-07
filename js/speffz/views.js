// Speffz trainer drawings: one 3D cube seen from any angle (yaw/pitch), optionally with the
// hidden faces floating behind it, plus a flat net. Pure SVG strings.
//
// Sticker slots are the BLD engine's Kociemba numbering (js/bld/cube.js): POS is the
// cubie centre (each axis -1, 0 or 1), NRM the sticker's outward normal.

import { FACES, POS, NRM } from '../bld/cube.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const lerp2 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = 40; // px per cubie
const GHOST = 1.7; // how far the floating faces sit out from the cube

// Looking at a corner of the cube: 35.26° above the horizon.
export const CORNER_PITCH = Math.atan(1 / Math.SQRT2);
export const HOME_VIEW = { yaw: Math.PI / 4, pitch: CORNER_PITCH }; // U F R
// the eight views straight at a cube corner
export const CORNER_VIEWS = [];
for (let k = 0; k < 4; k++) for (const s of [1, -1]) CORNER_VIEWS.push({ yaw: Math.PI / 4 + (k * Math.PI) / 2, pitch: s * CORNER_PITCH });

// From the cube towards the eye. yaw 0 = straight at F, yaw 90° = straight at R.
export const dirOf = ({ yaw, pitch }) => [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];

export function camera(dir) {
  const d = norm(dir);
  const r = norm(cross([0, 1, 0], d));
  const u = cross(d, r);
  return { d, r, u, P: (p) => [dot(p, r) * S, -dot(p, u) * S] };
}

export const faceNormal = (f) => NRM[FACES.indexOf(f) * 9 + 4];
export const facing = (slot, view) => dot(NRM[slot], dirOf(view));

function quad(centre, n, h) {
  const [a, b] = AXES.filter((v) => Math.abs(dot(v, n)) < 1e-9);
  return [[h, h], [h, -h], [-h, -h], [-h, h]].map(([i, j]) => add(add(centre, a, i), b, j));
}

function shade(hex, k) {
  const v = parseInt(hex.slice(1), 16);
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => Math.round(Math.min(255, c * k)));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}
const pts = (list) => list.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');

// o: {
//   view: {yaw, pitch}, fill(slot) → hex, ghosts: bool, label(slot) → string,
//   brackets: [{slot, cls}], crosses: [slot], cls: extra svg class
// }
export function cubeSVG(o) {
  const cam = camera(dirOf(o.view));
  const seen = (slot) => dot(NRM[slot], cam.d) > 1e-6;
  const shift = (slot) => (seen(slot) ? [0, 0, 0] : NRM[slot].map((v) => v * GHOST));
  const drawn = (slot) => seen(slot) || o.ghosts;
  const centreOf = (slot) => add(add(POS[slot], NRM[slot], 0.5), shift(slot));
  const k = (n) => 0.86 + 0.1 * dot(n, cam.u) - 0.06 * dot(n, cam.r);

  let ghosts = '', body = '', stickers = '', marks = '', labels = '';
  const sticker = (i, extra = '') => {
    const centre = i % 9 === 4;
    return `<polygon class="st${centre ? ' ctr' : ''}${extra}" data-slot="${centre ? '' : i}" points="${pts(quad(centreOf(i), NRM[i], 0.44).map(cam.P))}" fill="${shade(o.fill(i), k(NRM[i]))}"/>`;
  };
  // floating faces, farthest first
  if (o.ghosts) {
    const hidden = FACES.filter((f) => dot(faceNormal(f), cam.d) <= 1e-6)
      .sort((a, b) => dot(faceNormal(a), cam.d) - dot(faceNormal(b), cam.d));
    for (const f of hidden) {
      const n = faceNormal(f);
      const fi = FACES.indexOf(f);
      ghosts += `<g class="ghost"><polygon class="body" points="${pts(quad(add([0, 0, 0], n, 1.5 + GHOST), n, 1.5).map(cam.P))}"/>`;
      for (let j = 0; j < 9; j++) ghosts += sticker(fi * 9 + j);
      ghosts += '</g>';
    }
  }
  for (const f of FACES) {
    const n = faceNormal(f);
    if (dot(n, cam.d) <= 1e-6) continue;
    body += `<polygon class="body" points="${pts(quad(add([0, 0, 0], n, 1.5), n, 1.52).map(cam.P))}"/>`;
    const fi = FACES.indexOf(f);
    for (let j = 0; j < 9; j++) stickers += sticker(fi * 9 + j);
  }
  for (const b of o.brackets || []) {
    if (!drawn(b.slot)) continue;
    const q = quad(centreOf(b.slot), NRM[b.slot], 0.5).map(cam.P);
    let d = '';
    for (let i = 0; i < 4; i++) {
      const v = q[i], a = q[(i + 1) % 4], c = q[(i + 3) % 4];
      d += `M${pts([lerp2(v, a, 0.3)])}L${pts([v])}L${pts([lerp2(v, c, 0.3)])}`;
    }
    marks += `<path class="bracket ${b.cls || ''}" d="${d}"/>`;
  }
  for (const s of o.crosses || []) {
    if (!drawn(s)) continue;
    const q = quad(centreOf(s), NRM[s], 0.44).map(cam.P);
    const d = `M${pts([lerp2(q[0], q[2], 0.24)])}L${pts([lerp2(q[0], q[2], 0.76)])}M${pts([lerp2(q[1], q[3], 0.24)])}L${pts([lerp2(q[1], q[3], 0.76)])}`;
    marks += `<path class="cross-halo" d="${d}"/><path class="cross" d="${d}"/>`;
  }
  if (o.label) {
    for (let i = 0; i < 54; i++) {
      const lab = drawn(i) && o.label(i);
      if (!lab) continue;
      const [x, y] = cam.P(centreOf(i));
      labels += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${esc(lab)}</text>`;
    }
  }
  const R = (o.ghosts ? 4.0 : 2.75) * S;
  return `<svg class="cube-svg ${o.cls || ''}" viewBox="${-R} ${-R} ${2 * R} ${2 * R}" role="img" aria-label="Cube">`
    + `${ghosts}${body}${stickers}<g class="marks">${marks}</g><g class="labels">${labels}</g></svg>`;
}

// Standard net: U on top, L F R B across, D below (same layout as the BLD Memo page).
export const NET_POS = { U: [3, 0], L: [0, 3], F: [3, 3], R: [6, 3], B: [9, 3], D: [3, 6] };
export function netCell(slot) {
  const f = FACES[Math.floor(slot / 9)];
  const k = slot % 9;
  const [x0, y0] = NET_POS[f];
  return [x0 + (k % 3), y0 + Math.floor(k / 3)];
}

export function netSVG(o) {
  const U = 26, G = 2;
  let stickers = '', labels = '';
  for (let i = 0; i < 54; i++) {
    const [cx, cy] = netCell(i);
    const x = cx * U + G, y = cy * U + G, s = U - 2 * G;
    stickers += `<rect class="st" x="${x}" y="${y}" width="${s}" height="${s}" rx="4" fill="${o.fill(i)}"/>`;
    const lab = o.label(i);
    if (lab) labels += `<text x="${x + s / 2}" y="${y + s / 2}">${esc(lab)}</text>`;
  }
  return `<svg class="net-svg" viewBox="0 0 ${12 * U} ${9 * U}" role="img" aria-label="Cube net">${stickers}<g class="labels">${labels}</g></svg>`;
}
