// Correction editor logic (DOM-free). You edit the reconstruction's alg text; it is re-validated
// against the scramble, moves you kept keep their video times (so replay stays in sync), moves
// you added get times in between and are marked as yours, and the steps are re-run from the
// cube state. The camera's version is kept, so you can always go back to it.

import * as C from '../cube/cube.js';
import { writeMove, countSTM, countETM } from '../recon/moves.js';
import { detectSteps, formatReconstruction } from '../recon/steps.js';
import { caseTables } from './reconstruct.js';

/** Does scramble + alg solve the cube (any final orientation)? off = stickers wrong otherwise. */
export function checkEdit(scramble, algText) {
  let all;
  try { all = C.parseAlg(algText); } catch (e) { return { ok: false, error: e.message, off: null }; }
  const s = all.reduce((st, m) => C.apply(st, m.face, m.amount), C.applyAlg(C.solved(), scramble || ''));
  if (C.sameUpToRotation(s, C.solved()) !== null) return { ok: true, off: 0, moves: all.length, stm: countSTM(all) };
  let off = 54;
  for (const { gather } of C.ROTATIONS) { let n = 0; for (let j = 0; j < 54; j++) if (s[gather[j]] !== C.solved()[j]) n++; off = Math.min(off, n); }
  return { ok: false, off, moves: all.length };
}

/** Lines whose comment mentions "inspection" are inspection; everything else is the solve. */
export function splitAlg(algText) {
  const insp = [], solve = [];
  for (const line of algText.split('\n')) {
    const i = line.indexOf('//');
    const code = i >= 0 ? line.slice(0, i) : line, note = i >= 0 ? line.slice(i + 2) : '';
    const ms = code.trim() ? C.parseAlg(code) : [];
    (/inspection/i.test(note) ? insp : solve).push(...ms);
  }
  return { insp, solve };
}

/** Levenshtein alignment of b onto a (written tokens): for each b[j], the index in a it came from or -1. */
export function alignTokens(a, b) {
  const n = a.length, m = b.length;
  const d = Array.from({ length: n + 1 }, (_, i) => Int32Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const from = new Array(m).fill(-1), same = new Array(m).fill(false);
  let i = n, j = m;
  while (i > 0 && j > 0) {
    const sub = d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
    if (d[i][j] === sub) { from[j - 1] = i - 1; same[j - 1] = a[i - 1] === b[j - 1]; i--; j--; }
    else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  return { from, same };
}

/**
 * Build the corrected reconstruction.
 * @param solve   the saved solve ({ scr, ms, camera: { recon } })
 * @param algText your edited alg (inspection line(s) marked "// inspection")
 */
export async function applyEdit(solve, algText) {
  const chk = checkEdit(solve.scr, algText);
  if (!chk.ok) return { ok: false, check: chk };
  const orig = (solve.camera.reconCamera || solve.camera.recon);
  const tl = (orig && orig.timeline) || [];
  const origSolve = tl.filter((x) => x.step !== 'inspection'), origInsp = tl.filter((x) => x.step === 'inspection');
  const { insp, solve: mv } = splitAlg(algText);
  const timed = (ms, ref, fallbackT) => {
    const { from, same } = alignTokens(ref.map((x) => x.m), ms.map((m) => writeMove(m)));
    const out = ms.map((m, k) => {
      const r = from[k] >= 0 ? ref[from[k]] : null;
      return { face: m.face, amount: m.amount, t0: r ? r.t0 : null, t1: r ? r.t1 : null, conf: same[k] && r ? r.c ?? null : null, edited: !same[k] };
    });
    // moves you added: times between their neighbours (or the fallback)
    for (let k = 0; k < out.length; k++) {
      if (out[k].t1 !== null) continue;
      let a = k - 1; while (a >= 0 && out[a].t1 === null) a--;
      let b = k + 1; while (b < out.length && out[b].t1 === null) b++;
      const lo = a >= 0 ? out[a].t1 : fallbackT, hi = b < out.length ? out[b].t0 : lo + 300 * (b - a);
      const step = (hi - lo) / (b - a);
      for (let q = a + 1; q < b; q++) { out[q].t0 = Math.round(lo + step * (q - a - 1)); out[q].t1 = Math.round(lo + step * (q - a)); }
      k = b - 1;
    }
    return out;
  };
  // the camera's start grip leads the inspection line ("x2 y // inspection"): if you kept it, it
  // applies from the very first frame and is not your edit
  const grip = C.parseAlg(C.ROTATIONS[(orig && orig.startIdx) || 0].alg).map((m) => writeMove(m));
  const keptGrip = grip.length && insp.slice(0, grip.length).map((m) => writeMove(m)).join(' ') === grip.join(' ');
  const gripT = keptGrip ? insp.slice(0, grip.length).map((m) => ({ face: m.face, amount: m.amount, t0: -1e7, t1: -1e7, conf: null, edited: false })) : [];
  const inspT = [...gripT, ...timed(keptGrip ? insp.slice(grip.length) : insp, origInsp, -1000)];
  const solveT = timed(mv, origSolve, 0);
  let s = C.applyAlg(C.solved(), solve.scr || '');
  for (const m of inspT) s = C.apply(s, m.face, m.amount);
  const steps = detectSteps(s, solveT, { tables: await caseTables(), solveStart: 0 });
  const w = (ms) => ms.map((m) => writeMove(m)).join(' ');
  const mark = (m) => ({ m: writeMove(m), t0: m.t0, t1: m.t1, c: m.edited ? null : m.conf, ...(m.edited ? { edited: true } : {}) });
  const recon = {
    text: formatReconstruction({ scramble: solve.scr || '(no scramble)', inspection: inspT, steps, solveMs: solve.ms }),
    steps: steps.map((st) => ({ label: st.label, moves: w(st.moves), kind: st.kind || null, time: Math.round(st.stats.time),
      recog: Math.round(st.stats.recog), stm: st.stats.stm, tps: +st.stats.tpsStm.toFixed(2) })),
    inspection: w(inspT), solution: w(solveT),
    alg: [inspT.length ? `${w(inspT)} // inspection` : '', ...steps.filter((st) => st.moves.length).map((st) => `${w(st.moves)} // ${st.label}`)].filter(Boolean).join('\n'),
    stm: countSTM(solveT), etm: countETM(solveT), solveMs: solve.ms,
    // your inspection line already holds the grip, so replay starts from the scramble as shown
    startIdx: 0,
    timeline: [...inspT.map((m) => ({ ...mark(m), step: 'inspection' })), ...steps.flatMap((st) => st.moves.map((m) => ({ ...mark(m), step: st.label })))],
    endSolved: true, refined: !!(orig && orig.refined), edited: true, editedAt: Date.now(),
    editedMoves: [...inspT, ...solveT].filter((m) => m.edited).length,
  };
  return { ok: true, check: chk, recon };
}
