// Realistic solves built from real algs (MIT cubingapp lists), with the labels they must get.
// Shared by the step-detection tests and the camera end-to-end tests.
import * as C from '../cube/cube.js';
import { toLLFrame, caseState } from '../recon/cases.js';

const algSet = async (n) => (await (await fetch('/js/camera/data/algs/' + n + '.json')).json()).cases;

export async function buildSolve(r, kind) {
  const [f2l, oll, pll, coll, zbll] = await Promise.all(['F2L', 'OLL', 'PLL', 'COLL', 'ZBLL'].map(algSet));
  const pick = (a) => a[(r() * a.length) | 0];
  // F2L algs that provably insert into front-right only: undoing one from solved breaks the
  // FR pair and nothing else (keeps the cross and the other three pairs)
  const { solvedPairSet, crossSolved } = await import('../recon/steps.js');
  if (!buildSolve.fr) buildSolve.fr = Object.values(f2l).flatMap((c) => Object.keys(c.algs)).filter((a) => {
    const t = toLLFrame(caseState(a), 3);
    const ps = solvedPairSet(t);
    return crossSolved(t) && ps.size === 3 && !ps.has([t[22], t[13]].sort().join('-'));
  });
  const ruOnly = buildSolve.fr;
  const parts = [];
  parts.push({ alg: "F R' D2 L B U' D", label: 'cross' });
  for (let i = 0; i < 4; i++) parts.push({ alg: (i ? 'y ' : '') + pick(ruOnly), label: 'f2l' });
  let expect = {};
  if (kind === 'cfop') {
    const on = pick(Object.keys(oll)), pn = pick(Object.keys(pll));
    parts.push({ alg: 'U ' + Object.keys(oll[on].algs)[0], label: 'oll' });
    parts.push({ alg: Object.keys(pll[pn].algs)[0], label: 'pll' });
    expect = { oll: +on.split(' ')[1], pll: pn.replace(' perm', '') };
  } else if (kind === 'coll') {
    // a COLL alg that is not also an OLL alg (those are labelled OLL on purpose)
    const { canonical } = await import('../eval/score.js');
    const ollCanon = new Set(Object.values(oll).flatMap((c) => Object.keys(c.algs)).map((a) => JSON.stringify(canonical(a))));
    const cands = Object.entries(coll).filter(([, c]) => !ollCanon.has(JSON.stringify(canonical(Object.keys(c.algs)[0]))));
    const [cn, cc] = pick(cands);
    parts.push({ alg: Object.keys(cc.algs)[0], label: 'coll' });
    parts.push({ alg: "R U' R U R U R U' R' U' R2", label: 'pll' }); // Ua
    expect = { coll: cn };
  } else {
    const zn = pick(Object.keys(zbll));
    parts.push({ alg: Object.keys(zbll[zn].algs)[0], label: 'zbll' });
    expect = { zbll: zn };
  }
  parts.push({ alg: 'U2', label: 'auf' });
  const solution = parts.map((p) => p.alg).join(' ');
  const scramble = C.formatAlg ? null : C.invertAlg(C.parseAlg(solution)).map((m) => C.formatMove(m.face, m.amount)).join(' ');
  return { solution, scramble, expect };
}

