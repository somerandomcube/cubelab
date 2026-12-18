// CFOP step detection from the tracked cube STATE (never from move patterns), plus
// per-step stats and the human-style reconstruction text.
//
//   cross            first moment 4 edges of a cross colour match their centres
//   x/xx/xxxcross    that cross's pairs already solved at that moment
//   F2L n / n+m      each time a new pair is solved with the cross intact (named by colours)
//   last slot +EO/CO the last insertion also oriented the LL edges (ZBLS-style) / corners (WV-style)
//   OLL / PLL / COLL→EPLL / ZBLL / 1LLL / LL, skips, AUF on its own line

import * as C from '../cube/cube.js';
import { canonical } from '../eval/score.js';
import { toLLFrame, f2lSolved, llKeys, isLLOriented, llEdgesOriented, llCornersOriented, llSolvedModAUF, llCornersSolved, NAMED_ALGS } from './cases.js';
import { writeMove, stepStats, countSTM, countETM, tps } from './moves.js';

export const DEFAULT_COLOUR_NAMES = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];

// In the LL frame (cross colour on D): slots as [corner stickers], [edge stickers]
const SLOTS = [
  { c: [29, 26, 15], e: [23, 12], faces: [22, 13] },  // front-right
  { c: [27, 24, 44], e: [21, 41], faces: [22, 40] },  // front-left
  { c: [35, 17, 51], e: [14, 48], faces: [13, 49] },  // back-right
  { c: [33, 42, 53], e: [39, 50], faces: [40, 49] },  // back-left
];
const centreOf = (i) => (((i / 9) | 0) * 9) + 4;

export function crossSolved(t) { // LL frame
  return [28, 30, 32, 34].every((i) => t[i] === t[31]) && [25, 16, 52, 43].every((i) => t[i] === t[centreOf(i)]);
}
export function solvedPairs(t) {
  return SLOTS.map((sl) => [...sl.c, ...sl.e].every((i) => t[i] === t[centreOf(i)]));
}
/** Solved pairs identified by their two side colours (stable across y rotations): Set of 'a-b' keys. */
export function solvedPairSet(t) {
  const out = new Set();
  SLOTS.forEach((sl, k) => {
    if ([...sl.c, ...sl.e].every((i) => t[i] === t[centreOf(i)])) out.add(sl.faces.map((f) => t[f]).sort().join('-'));
  });
  return out;
}
const pairLabel = (key, names) => key.split('-').map((c) => names[+c]).join('-');

/** strip leading rotations/U moves and trailing U moves (pre/post AUF) */
function core(moves) {
  let a = 0, b = moves.length;
  while (a < b && (C.isRotation(moves[a].face) || moves[a].face === 'U')) a++;
  while (b > a && moves[b - 1].face === 'U') b--;
  return moves.slice(a, b);
}
function matchAlg(moves, list) {
  const key = JSON.stringify(canonical(core(moves)));
  for (const { name, alg } of list) if (JSON.stringify(canonical(core(C.parseAlg(alg)))) === key) return name;
  return null;
}
function namedAlg(moves) {
  const key = JSON.stringify(canonical(core(moves)));
  for (const [alg, name] of Object.entries(NAMED_ALGS)) if (JSON.stringify(canonical(C.parseAlg(alg))) === key) return name;
  return null;
}

/**
 * @param start   state at solve start (after scramble + inspection rotations)
 * @param moves   written solve moves [{face, amount, t0, t1, ...}] in your frame
 * @param o.crossColours colour indices allowed as cross (default white+yellow = [0, 3])
 * @param o.tables       from loadCaseTables()
 * @param o.solveStart / o.solveEnd  timer start/stop (ms)
 */
export function detectSteps(start, moves, o = {}) {
  const crossColours = o.crossColours || [0, 3];
  const names = o.colourNames || DEFAULT_COLOUR_NAMES;
  const T = o.tables;
  // prefix states
  const states = [start];
  for (const m of moves) states.push(C.apply(states[states.length - 1], m.face, m.amount));
  const N = moves.length;
  const steps = [];
  const mk = (label, a, b, extra = {}) => steps.push({ label, from: a, to: b, ...extra });

  // cross
  let crossIdx = -1, cc = null;
  for (let k = 0; k <= N && crossIdx < 0; k++) {
    for (const c of crossColours) if (crossSolved(toLLFrame(states[k], c))) { crossIdx = k; cc = c; break; }
  }
  if (crossIdx < 0) { mk('unrecognised (no cross found)', 0, N); return finish(steps, moves, o); }
  const LL = (k) => toLLFrame(states[k], cc);
  const p0 = solvedPairSet(LL(crossIdx));
  const n0 = p0.size;
  const crossName = ['cross', 'xcross', 'xxcross', 'xxxcross', 'xxxxcross'][n0];
  const crossPairs = [...p0].map((k) => pairLabel(k, names));
  mk(`${crossName} (${names[cc]}${crossPairs.length ? ', ' + crossPairs.join(', ') : ''})`, 0, crossIdx, { kind: 'cross' });

  // F2L pairs (identified by colours, so rotations between pairs don't confuse them)
  let best = n0, prev = crossIdx, f2lIdx = n0 === 4 ? crossIdx : -1;
  let credited = new Set(p0);
  for (let k = crossIdx + 1; k <= N && best < 4; k++) {
    const t = LL(k);
    if (!crossSolved(t)) continue;
    const ps = solvedPairSet(t);
    const n = ps.size;
    if (n > best) {
      const fresh = [...ps].filter((key) => !credited.has(key));
      const nums = Array.from({ length: n - best }, (_, i) => best + 1 + i).join('+');
      let label = `F2L ${nums} (${(fresh.length ? fresh : [...ps]).map((key) => pairLabel(key, names)).join(', ')})`;
      if (n === 4) {
        const before = LL(prev);
        const eoNow = llEdgesOriented(t) && !llEdgesOriented(before);
        const coNow = llCornersOriented(t) && !llCornersOriented(before);
        if (eoNow && coNow) label += ' + OLL (last slot oriented the LL)';
        else if (eoNow) label += ' + EO (ZBLS-style)';
        else if (coNow) label += ' + CO (WV-style)';
        f2lIdx = k;
      }
      mk(label, prev, k, { kind: 'f2l' });
      best = n; prev = k;
      for (const key of ps) credited.add(key);
    }
  }
  if (f2lIdx < 0) { if (prev < N) mk('unrecognised (F2L not finished)', prev, N); return finish(steps, moves, o); }

  // last layer
  const tF = LL(f2lIdx);
  let kOLL = -1, kPLL = -1, kC = -1;
  for (let k = f2lIdx; k <= N; k++) {
    const t = LL(k);
    if (kOLL < 0 && isLLOriented(t)) kOLL = k;
    if (kC < 0 && llEdgesOriented(t) && llCornersSolved(t)) kC = k;
    if (llSolvedModAUF(t)) { kPLL = k; break; }
  }
  if (kPLL < 0) { mk('LL (not solved at timer stop)', f2lIdx, N, { kind: 'll' }); return finish(steps, moves, o); }
  const keysF = llKeys(tF);
  const look = (map, key) => (T && map ? map.get(key) : null);
  if (kPLL === f2lIdx) mk('LL skip', f2lIdx, f2lIdx, { kind: 'll' });
  else if (kOLL === kPLL) {
    // solved in one go (no intermediate milestone)
    if (llEdgesOriented(tF)) {
      const z = look(T && T.zbll, keysF.full);
      const p = look(T && T.pll, keysF.full);
      if (isLLOriented(tF)) mk(`OLL skip → PLL ${p ? p.name : '?'}`, f2lIdx, kPLL, { kind: 'pll' });
      else mk(z ? `ZBLL ${z.subset} (${z.name})` : 'ZBLL (case not in table)', f2lIdx, kPLL, { kind: 'zbll' });
    } else mk('1LLL', f2lIdx, kPLL, { kind: '1lll' });
  } else {
    const ollMoves = moves.slice(f2lIdx, kOLL);
    let first;
    if (kOLL === f2lIdx) first = null;
    else {
      // COLL only when the executed alg is a COLL alg that is not also an OLL alg (e.g. the
      // usual Pi OCLL alg appears in both lists — a human writes that as OLL 22 → EPLL)
      const collCase = llEdgesOriented(tF) && kC === kOLL && !matchAlg(ollMoves, T ? T.algs.oll : [])
        ? matchAlg(ollMoves, T ? T.algs.coll : []) : null;
      if (collCase) {
        const c = look(T && T.coll, keysF.coll);
        first = `COLL ${c ? c.name : collCase}`;
      } else {
        const oc = look(T && T.oll, keysF.oll);
        const alg = namedAlg(ollMoves);
        first = oc ? `OLL ${oc.num}${oc.nick ? ` (${oc.nick})` : ''}` : 'OLL (case not in table)';
        if (alg && (!oc || oc.nick !== alg)) first += ` — ${alg}`;
      }
    }
    if (first) mk(first, f2lIdx, kOLL, { kind: 'oll' });
    else mk('OLL skip', f2lIdx, f2lIdx, { kind: 'oll' });
    const pc = look(T && T.pll, llKeys(LL(kOLL)).full);
    mk(`PLL ${pc ? pc.name : '?'}`, kOLL, kPLL, { kind: 'pll' });
  }
  if (kPLL < N) mk('AUF', kPLL, N, { kind: 'auf' });
  return finish(steps, moves, o);
}

function finish(steps, moves, o) {
  let prevEnd = o.solveStart ?? (moves[0] ? moves[0].t0 : 0);
  for (const s of steps) {
    const ms = moves.slice(s.from, s.to);
    s.moves = ms;
    s.stats = stepStats(ms, prevEnd, ms.length ? ms[ms.length - 1].t1 : prevEnd);
    if (ms.length) prevEnd = ms[ms.length - 1].t1;
  }
  return steps;
}

const f2 = (ms) => (ms / 1000).toFixed(2);

/** Human-style reconstruction text (the format from the brief). */
export function formatReconstruction({ scramble, inspection = [], steps, solveMs, opts = {} }) {
  const lines = [`Scramble: ${scramble}`, ''];
  const w = (ms) => ms.map((m) => writeMove(m, opts)).join(' ');
  if (inspection.length) lines.push(`${w(inspection)}   // inspection`);
  const pad = Math.max(10, ...steps.map((s) => w(s.moves).length)) + 2;
  for (const s of steps) {
    const st = s.stats;
    const extra = s.moves.length ? `   ${f2(st.time)}s  (recog ${f2(st.recog)}s)  ${st.tpsStm.toFixed(1)} TPS` : '';
    lines.push(`${w(s.moves).padEnd(pad)}// ${s.label}${extra}`);
  }
  const all = steps.flatMap((s) => s.moves);
  const stm = countSTM(all), etm = countETM(all) + inspection.length * 0;
  lines.push('', `${f2(solveMs)}s | ${stm} STM | ${etm} ETM | ${tps(stm, solveMs).toFixed(2)} TPS (STM) | ${tps(etm, solveMs).toFixed(2)} TPS (ETM)`);
  return lines.join('\n');
}
