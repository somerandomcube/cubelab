// Does an alg solve a ZBLL case, and which one? Worked out by cubing.js, not by this site's own cube
// code, so it can catch a mistake in either. Used for the alg import and for algs you add yourself.

import { loadCubing } from '../vendor.js';

let ready = null;
async function start() {
  const [{ puzzles }, { Alg }] = await Promise.all([loadCubing('puzzles'), loadCubing('alg')]);
  const kp = await puzzles['3x3x3'].kpuzzle(), solved = kp.defaultPattern(), T = (a) => kp.algToTransformation(a), rots = [];
  for (const a of ['', 'x', 'x2', "x'", 'z', "z'"]) for (const b of ['', 'y', 'y2', "y'"]) rots.push(T(`${a} ${b}`.trim()));
  // the last layer as three lists, and what a U turn before or after it does to them
  const u = solved.applyAlg('U').patternData, src = u.CORNERS.pieces.slice(0, 4), srcE = u.EDGES.pieces.slice(0, 4);
  const after = (s) => ({ c: src.map((i) => s.c[i]), o: src.map((i) => s.o[i]), e: srcE.map((i) => s.e[i]) }), before = (s) => ({ c: s.c.map((p) => src[p]), o: s.o, e: s.e.map((p) => srcE[p]) });
  const canon = (s) => { let best = null; for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) { const k = [...s.c, ...s.o, ...s.e].join(''); if (!best || k < best) best = k; s = before(s); } s = after(s); } return best; };
  const classify = (p) => {
    const { CORNERS: c, EDGES: e } = p.patternData;
    for (let i = 4; i < 12; i++) if ((i < 8 && (c.pieces[i] !== i || c.orientation[i])) || e.pieces[i] !== i || e.orientation[i]) return { why: 'It breaks the first two layers.' };
    if (e.orientation.slice(0, 4).some(Boolean)) return { why: 'It starts from a last layer with flipped edges, so it isn’t a ZBLL alg.' };
    if (!c.orientation.slice(0, 4).some(Boolean)) return { why: 'It only moves pieces around, so it’s a PLL.' };
    return { key: canon({ c: c.pieces.slice(0, 4), o: c.orientation.slice(0, 4), e: e.pieces.slice(0, 4) }) };
  };
  return { kp, solved, rots, canon, classify, Alg };
}
/** → { key } for the case it solves (the U turns at either end don't matter), or { why } */
export async function caseOf(text) {
  const { kp, solved, rots, classify, Alg } = await (ready ||= start());
  try {
    const alg = Alg.fromString(String(text).replace(/[’‘`´]/g, "'")).toString(); if (!alg.trim()) return { why: 'Type an alg first.' };
    const back = kp.algToTransformation(alg).invert();
    for (const r of rots) { // algs that turn the whole cube over end with the centres elsewhere
      const p = solved.applyTransformation(r).applyTransformation(back); if (!p.patternData.CENTERS.pieces.every((v, i) => v === i)) continue;
      if (!p.applyAlg(alg).experimentalIsSolved({ ignorePuzzleOrientation: true, ignoreCenterOrientation: true })) return { why: 'It doesn’t solve the cube.' };
      return classify(p);
    }
    return { why: 'It leaves the centres mixed up.' };
  } catch { return { why: 'That isn’t an alg I can read.' }; }
}
/** every case there is, counted without any alg list: last layers with the edges oriented and the corners not */
export async function allKeys() {
  const { canon } = await (ready ||= start()), out = new Set();
  const perms = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]))), odd = (a) => { let n = 0; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) n += a[i] > a[j]; return n & 1; }, P = perms([0, 1, 2, 3]);
  for (const c of P) for (const e of P) if (odd(c) === odd(e)) for (let n = 1; n < 27; n++) { const o = [n % 3, ((n / 3) | 0) % 3, (n / 9) | 0]; out.add(canon({ c, o: [...o, (3 - ((o[0] + o[1] + o[2]) % 3)) % 3], e })); }
  return out;
}
