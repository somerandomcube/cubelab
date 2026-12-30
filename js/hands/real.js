// Left against right in the solves you've already done with a smart cube: how much each hand turns, and how long the
// same two turns take in mirror image (R U against L' U'). Only solves whose last-layer alg gives away which side
// faced you: turned round by y2, R and L swap and everything here would be the wrong way round.

import * as C from '../camera/cube/cube.js';
import { store } from '../state.js';
import { analysisOf, sameFromBack } from '../smart/recon.js';

const FLOW = 330; // ms: a longer gap between two turns is thinking, not turning
const SWAP = { R: 'L', L: 'R' }, name = (m) => m.face + (m.amount < 0 ? "'" : ''), flip = (n) => (SWAP[n[0]] || n[0]) + (n.length > 1 ? '' : "'");

export const recorded = (last = 150) => Object.values(store.sessions).filter((s) => s.event === '333' && (!s.sub || s.sub === 'daily')).flatMap((s) => s.solves).filter((x) => x.bt && x.pen !== 'dnf' && x.ms > 0).sort((a, b) => a.ts - b.ts).slice(-last);

/** analyses → { solves, R, L (turns), y (whole-cube turns before the last layer, a solve), pairs: { all, L }, ratio (left's speed as a part of right's on the same two turns), n } or null */
export function handsOf(list) {
  const out = { solves: 0, R: 0, L: 0, y: 0, pairs: { all: 0, L: 0 }, ratio: null, n: 0 }, two = new Map();
  for (const a of list) {
    if (!a || a.method !== 'cfop' || !a.solved || !a.steps.some((s) => s.alg && !sameFromBack(s.alg))) continue; out.solves++;
    for (const st of a.steps) {
      const ms = st.list;
      for (const m of ms) { if (/^[Rr]$/.test(m.face)) out.R++; else if (/^[Ll]$/.test(m.face)) out.L++; else if (m.face === 'y' && st.kind === 'f2l') out.y++; }
      if (st.kind === 'f2l') { out.pairs.all++; if (ms.some((m) => /^[Ll]$/.test(m.face)) && !ms.some((m) => /^[Rr]$/.test(m.face))) out.pairs.L++; }
      for (let i = 1; i < ms.length; i++) {
        const [p, q] = [ms[i - 1], ms[i]], d = q.t1 - p.t1; if (C.isRotation(p.face) || C.isRotation(q.face) || Math.abs(p.amount) === 2 || Math.abs(q.amount) === 2 || d > FLOW || d <= 0) continue;
        const k = `${name(p)} ${name(q)}`; if (!two.has(k)) two.set(k, []); two.get(k).push(d);
      }
    }
  }
  if (!out.solves) return null; out.y /= out.solves;
  let sum = 0, w = 0; const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const [k, r] of two) { if (!/R/.test(k) || /L/.test(k)) continue; const l = two.get(k.split(' ').map(flip).join(' ')); if (!l || l.length < 3 || r.length < 3) continue; const q = (r.length * l.length) / (r.length + l.length); sum += q * Math.log(mean(r) / mean(l)); w += q; out.n += l.length; }
  if (w && out.n >= 60) out.ratio = Math.exp(sum / w); return out;
}

/** the same for your last solves; reads them a few at a time so the page stays quick. alive(): still wanted? */
export async function fromSolves(alive = () => true, last = 150) {
  const list = recorded(last), read = []; let t = performance.now();
  for (const s of list) { read.push(await analysisOf(s)); if (performance.now() - t > 24) { await new Promise((r) => setTimeout(r)); t = performance.now(); if (!alive()) return null; } }
  return handsOf(read);
}
