// The 472 cases with their algs (built by tools/zbll_import.py from ZBTrain's lists), plus your choices.

import * as C from '../camera/cube/cube.js';
import { coreTurns, turnWord } from './algs.js';

export const SET_NAMES = { T: 'T', U: 'U', L: 'L', Pi: 'Pi', H: 'H', S: 'Sune', AS: 'Antisune' };
let cases = [], sets = [], source = null; const byId = new Map(), byKey = new Map(), mine = new Map();
export async function loadCases(own = []) {
  if (!cases.length) {
    const d = await (await fetch(new URL('./data/zbll.json', import.meta.url))).json(); ({ cases, sets } = d); source = { ...d.source, checked: d.checked };
    for (const c of cases) { c.name = `${SET_NAMES[c.set]} ${c.sub} #${c.n}`; byId.set(c.id, c); byKey.set(c.key, c); }
  }
  for (const x of own) mine.set(x.id, x); return { cases, sets, source, byId, byKey };
}
export const caseById = (id) => byId.get(id), caseByKey = (k) => byKey.get(k);
export const inSub = (set, sub) => cases.filter((c) => c.set === set && c.sub === sub), inSet = (set) => cases.filter((c) => c.set === set);
/** your algs for a case: { main, own } */
export const yours = (id) => mine.get(id) || { id, main: null, own: [] };
export const remember = (x) => { mine.set(x.id, x); return x; };
/** every alg of a case, yours first: [{ alg, by?, own? }] */
export const algsOf = (c) => [...yours(c.id).own.map((alg) => ({ alg, own: true })), ...c.algs];
export const mainAlg = (c) => yours(c.id).main || c.algs[0].alg;
/** main alg first, as waysFor wants them */
export const ranked = (c) => { const m = mainAlg(c); return [m, ...algsOf(c).map((a) => a.alg).filter((a) => a !== m)]; };

const starts = new Map();
/** the case as it looks from where an alg starts */
export function startOf(alg) {
  if (!starts.has(alg)) { let s = C.solved(); for (const m of coreTurns(alg).reverse()) s = C.apply(s, m[0], m.length > 1 ? 1 : -1); starts.set(alg, s); } return starts.get(alg);
}
/** a random one of the 16 ways a case can lie: turned before and after */
export function deal(c, roll = Math.random) { const a = Math.floor(roll() * 4), b = Math.floor(roll() * 4); let s = b ? C.apply(C.solved(), 'U', b) : C.solved(); for (const m of coreTurns(c.algs[0].alg).reverse()) s = C.apply(s, m[0], m.length > 1 ? 1 : -1); return a ? C.apply(s, 'U', a) : s; }
/** would these setup moves just be one of the case's algs backwards? */
export function givesAway(c, setup) { const back = turnWord(C.parseAlg(setup.join(' ')).reverse().flatMap((m) => Array(Math.abs(m.amount)).fill(m.face + (m.amount > 0 ? "'" : '')))); return algsOf(c).some((a) => [0, 1, 2, 3].some((f) => turnWord(coreTurns(a.alg, f)) === back)); }
