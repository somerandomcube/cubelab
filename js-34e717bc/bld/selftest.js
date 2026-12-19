// Self-test for the BLD engine. Run in the browser console:
//   (await import('/js/bld/selftest.js')).run(200)
// Verifies every table algorithm against the cube model, then solves random
// scrambles with every method combination / order / orientation and replays each
// generated solution on the scrambled cube.

import { expand, permOf, compose, keyOf, samePerm, invertPerm, applyMoves, identity, isSolved, movedSlots } from './cube.js';
import { TYPE, PIECE, slotOf, aligned, stickerName, COLOR_LIST, OPPOSITE, SPEFFZ } from './pieces.js';
import { ALG, M2_CLASSIC, M2_ADVANCED, OROZCO_CORNERS, OROZCO_EDGES, PLL, tau } from './algbank.js';
import { solveBLD, METHODS, defaultHelper } from './methods.js';

const S = slotOf;

export function checkTables() {
  const errors = [];
  const sigma = compose(permOf(['M2']), tau(S('DF'), S('UB')));
  for (const [setName, table] of [['classic', M2_CLASSIC], ['advanced', M2_ADVANCED]]) {
    for (const [name, alg] of Object.entries(table)) {
      const want = compose(tau(S('DF'), S(name)), sigma);
      if (!samePerm(permOf(expand(alg)), want)) errors.push(`M2 ${setName} ${name}: ${alg}`);
    }
  }
  for (const [label, table, b, h] of [['Orozco corners', OROZCO_CORNERS, 'UFR', 'UBR'], ['Orozco edges', OROZCO_EDGES, 'UF', 'UR']]) {
    for (const [name, alg] of Object.entries(table)) {
      const x = S(name);
      // listed algs do helper -> target -> buffer = tau(h) then tau(x)
      const want = compose(tau(S(b), S(h)), tau(S(b), x));
      if (!samePerm(permOf(expand(alg)), want)) errors.push(`${label} ${name}: ${alg}`);
    }
  }
  const uLayer = (i) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 18, 19, 20, 36, 37, 38, 45, 46, 47].includes(i);
  for (const [n, a] of Object.entries(PLL)) {
    const p = permOf(expand(a));
    if (movedSlots(p).some((i) => !uLayer(i) || i === 4)) errors.push(`PLL ${n} touches more than the U layer`);
  }
  const T = permOf(expand(ALG.T)), Ja = permOf(expand(ALG.Ja)), Jb = permOf(expand(ALG.Jb));
  const sideT = compose(tau(S('UFR'), S('UBR')), identity());
  if (!samePerm(T, compose(tau(S('UR'), S('UL')), sideT))) errors.push('T perm');
  if (!samePerm(Ja, compose(tau(S('UR'), S('UB')), sideT))) errors.push('Ja perm');
  if (!samePerm(Jb, compose(tau(S('UR'), S('UF')), sideT))) errors.push('Jb perm');
  const Y = permOf(expand(ALG.Y));
  if (!samePerm(Y, compose(tau(S('UBL'), S('RDF')), tau(S('UB'), S('UL'))))) errors.push('modified Y perm');
  const OPp = permOf(expand(ALG.OPparity));
  if (!samePerm(OPp, compose(tau(S('UFR'), S('UBR')), tau(S('UB'), S('UL'))))) errors.push('OP parity');
  const M2p = permOf(expand(ALG.M2parity));
  if (!samePerm(M2p, compose(tau(S('UB'), S('UL')), sigma))) errors.push('M2 parity');
  return errors;
}

// ---- random scrambles

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

export function randomScramble(n = 22) {
  const faces = ['U', 'D', 'R', 'L', 'F', 'B'];
  const out = [];
  let last = '';
  while (out.length < n) {
    const f = pick(faces);
    if (f === last) continue;
    last = f;
    out.push(f + pick(['', "'", '2']));
  }
  // WCA-style BLD orientation randomisation
  if (rnd() < 0.7) out.push(pick(['Rw', 'Rw2', "Rw'", 'Fw', 'Fw2', "Fw'"]));
  if (rnd() < 0.7) out.push(pick(['Uw', 'Uw2', "Uw'"]));
  return out.join(' ');
}

function randomHold() {
  const top = pick(COLOR_LIST);
  const front = pick(COLOR_LIST.filter((c) => c !== top && c !== OPPOSITE[top]));
  return { top, front };
}

function cfgFor(type, method, custom) {
  const meta = METHODS[type][method];
  let buffer = S(meta.buffer);
  if (custom && !meta.fixed) {
    const slots = [];
    for (let i = 0; i < 54; i++) if (TYPE[i] === type) slots.push(i);
    buffer = pick(slots);
  }
  let helper = meta.fixed ? S(meta.helper) : (custom ? defaultHelper(type, method, buffer) : S(meta.helper));
  if (type === 'c' && method === 'op' && !custom) helper = defaultHelper(type, method, buffer);
  return { method, buffer, helper, anyOrientation: false };
}

// the same letter twice in a row: must never come up (js/pairs leaves AA, BB … out)
const doubled = (targets) => targets.some((x, i) => i > 0 && x === targets[i - 1]);

export function run(n = 100, { custom = false, seed: sd = 12345, log = false } = {}) {
  seed = sd;
  const t0 = performance.now();
  const tableErrors = checkTables();
  const stats = { solves: 0, failures: [], parityEnd: {}, between: {}, moves: {}, tableErrors };
  const eMethods = Object.keys(METHODS.e), cMethods = Object.keys(METHODS.c);
  for (let k = 0; k < n; k++) {
    const scramble = randomScramble();
    const hold = rnd() < 0.5 ? { top: 'white', front: 'green' } : randomHold();
    for (const em of eMethods) for (const cm of cMethods) for (const order of ['edges', 'corners']) {
      const config = {
        scramble, scrOri: { top: 'white', front: 'green' }, hold, order,
        e: cfgFor('e', em, custom), c: cfgFor('c', cm, custom),
        m2Set: rnd() < 0.5 ? 'advanced' : 'classic', letters: { c: SPEFFZ, e: SPEFFZ },
      };
      if (config.e.helper == null || config.c.helper == null) continue;
      const combo = `${em}/${cm}/${order}`;
      try {
        const r = solveBLD(config);
        stats.solves++;
        if (!r.verified) stats.failures.push({ combo, scramble, hold, why: 'not solved' });
        if ([r.first, r.second].some((p) => doubled(p.targets))) stats.failures.push({ combo, scramble, hold, why: 'double letter' });
        for (const p of [r.first, r.second]) if (p.cancelled != null) stats.cancelled = (stats.cancelled || 0) + 1;
        if (r.endFix) stats.parityEnd[combo] = (stats.parityEnd[combo] || 0) + 1;
        if (r.between) stats.between[combo] = (stats.between[combo] || 0) + 1;
        stats.moves[combo] = (stats.moves[combo] || 0) + r.allMoves.length;
      } catch (e) {
        stats.failures.push({ combo, scramble, hold, why: e.message, buffers: [stickerName(config.e.buffer), stickerName(config.c.buffer)] });
        if (log) console.error(combo, scramble, e);
      }
    }
  }
  for (const c of Object.keys(stats.moves)) stats.moves[c] = Math.round(stats.moves[c] / n);
  stats.ms = Math.round(performance.now() - t0);
  return stats;
}
