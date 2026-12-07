import { test, assert, eq, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { loadCaseTables, toLLFrame, llKeys, f2lSolved, isLLOriented, caseState } from '../recon/cases.js';
import { detectSteps, formatReconstruction } from '../recon/steps.js';
import { mergeQuarterTurns } from '../recon/moves.js';
import { buildSolve } from './solves.js';

const algSet = async (n) => (await (await fetch('/js/camera/data/algs/' + n + '.json')).json()).cases;

test('cases: tables build cleanly — 57 OLL, 21 PLL, 40 COLL distinct', async () => {
  const T = await loadCaseTables();
  eq(T.problems, [], 'table problems');
  eq(T.oll.size, 57, 'OLL'); eq(T.pll.size, 21, 'PLL'); eq(T.coll.size, 40, 'COLL');
  assert(T.zbll.size >= 400, 'ZBLL ' + T.zbll.size);
});

test('cases: every LL state seen falls in exactly one OLL / PLL class (complete + correct)', async () => {
  const T = await loadCaseTables();
  const [oll, pll] = await Promise.all([algSet('OLL'), algSet('PLL')]);
  const llAlgs = [...Object.values(oll), ...Object.values(pll)].flatMap((c) => Object.keys(c.algs)).map((a) => C.parseAlg(a));
  const pllAlgs = Object.values(pll).flatMap((c) => Object.keys(c.algs)).map((a) => C.parseAlg(a));
  const r = rng(17);
  const ollSeen = new Set(), pllSeen = new Set();
  let s = C.solved();
  for (let k = 0; k < 6000; k++) {
    s = C.apply(s, 'U', (r() * 4) | 0);
    s = C.applyAlg(s, llAlgs[(r() * llAlgs.length) | 0]);
    const t = toLLFrame(s, 3);
    assert(f2lSolved(t), 'LL algs must keep F2L');
    const keys = llKeys(t);
    ollSeen.add(keys.oll);
    if (isLLOriented(t)) pllSeen.add(keys.full);
    // also exercise PLL states directly
    let ps = C.solved();
    for (let j = 0; j < 3; j++) ps = C.applyAlg(C.apply(ps, 'U', (r() * 4) | 0), pllAlgs[(r() * pllAlgs.length) | 0]);
    const p = toLLFrame(ps, 3);
    pllSeen.add(llKeys(p).full);
  }
  const solvedKeys = llKeys(toLLFrame(C.solved(), 3));
  eq(ollSeen.size, 58, 'distinct orientation classes (57 + solved)');
  for (const k of ollSeen) assert(k === solvedKeys.oll || T.oll.has(k), 'OLL class not in table: ' + k);
  eq(pllSeen.size, 22, 'distinct permutation classes (21 + solved)');
  for (const k of pllSeen) assert(k === solvedKeys.full || T.pll.has(k), 'PLL class not in table');
});

test('cases: pre- and post-AUF and viewing side do not change the case', async () => {
  const T = await loadCaseTables();
  const base = toLLFrame(caseState("R U R' U' R' F R2 U' R' U' R U R' F'"), 3); // T perm
  eq(T.pll.get(llKeys(base).full).name, 'T');
  for (const pre of ['U', 'U2', "U'"]) for (const post of ['', 'U', 'y', "y'"]) {
    const s = toLLFrame(C.applyAlg(caseState(`${post} R U R' U' R' F R2 U' R' U' R U R' F'`), pre), 3);
    eq(T.pll.get(llKeys(s).full).name, 'T', `${pre}/${post}`);
  }
  eq(T.oll.get(llKeys(toLLFrame(caseState("U R U R' U R U2 R'"), 3)).oll).nick, 'Sune');
});

test('steps: CFOP solves built from real algs are labelled cross → F2L 1-4 → OLL n → PLL x → AUF', async () => {
  const T = await loadCaseTables();
  const r = rng(23);
  let checked = 0;
  for (let k = 0; k < 40; k++) {
    const { solution, scramble, expect } = await buildSolve(r, 'cfop');
    const start = C.applyAlg(C.solved(), scramble);
    let t = 0;
    const moves = C.parseAlg(solution).map((m) => { t += 120; return { ...m, t0: t, t1: t + 80, conf: 1 }; });
    const steps = detectSteps(start, moves, { tables: T, solveStart: 0 });
    const kinds = steps.map((s) => s.kind);
    if (kinds[0] !== 'cross' || steps[0].label.startsWith('x')) continue; // accidental xcross: skip sample
    eq(kinds, ['cross', 'f2l', 'f2l', 'f2l', 'f2l', 'oll', 'pll', 'auf'], solution);
    assert(steps[5].label.startsWith(`OLL ${expect.oll}`), `${steps[5].label} vs OLL ${expect.oll}`);
    eq(steps[6].label, `PLL ${expect.pll}`);
    for (let i = 1; i <= 4; i++) assert(steps[i].label.startsWith(`F2L ${i} (`), steps[i].label);
    checked++;
  }
  assert(checked >= 30, 'too many skipped samples: ' + checked);
});

test('steps: COLL → EPLL and ZBLL are recognised', async () => {
  const T = await loadCaseTables();
  const r = rng(29);
  for (const kind of ['coll', 'zbll']) for (let k = 0; k < 10; k++) {
    const { solution, scramble, expect } = await buildSolve(r, kind);
    const moves = C.parseAlg(solution).map((m, i) => ({ ...m, t0: i * 100, t1: i * 100 + 70 }));
    const steps = detectSteps(C.applyAlg(C.solved(), scramble), moves, { tables: T, solveStart: 0 });
    const ll = steps.filter((s) => ['oll', 'pll', 'zbll', 'coll', '1lll'].includes(s.kind)).map((s) => s.label);
    if (kind === 'coll') { assert(ll[0].startsWith('COLL'), ll.join(' | ')); eq(ll[1], 'PLL Ua'); }
    else assert(ll[0].startsWith('ZBLL') && ll.length === 1, ll.join(' | '));
  }
});

test('steps: reconstruction text has the brief\'s layout and correct STM/ETM', async () => {
  const T = await loadCaseTables();
  const { solution, scramble } = await buildSolve(rng(31), 'cfop');
  const raw = C.parseAlg(solution).map((m, i) => ({ ...m, t0: 500 + i * 110, t1: 560 + i * 110 }));
  const moves = mergeQuarterTurns(raw);
  const steps = detectSteps(C.applyAlg(C.solved(), scramble), moves, { tables: T, solveStart: 400 });
  const txt = formatReconstruction({ scramble, inspection: C.parseAlg('x2 y'), steps, solveMs: 8000 });
  const stm = moves.filter((m) => !C.isRotation(m.face)).length;
  assert(txt.startsWith('Scramble: '), txt);
  assert(txt.includes('// inspection'), 'inspection line');
  assert(new RegExp(`\\| ${stm} STM \\| ${moves.length} ETM \\|`).test(txt), txt.split('\n').pop());
  assert(/\/\/ PLL \w+/.test(txt) && /\/\/ AUF/.test(txt), txt);
});
