// (await import('/js/pairs/selftest.js')).check() → [] when the starter words are sound.
import { DEFAULT_WORDS, ROW_LENGTHS, AZ } from './words.js';
import { parseImport, allPairs, getWord, isDouble, mergeWords, defaultWord } from './store.js';
import { grade, pickNext } from './train.js';

export function check() {
  const errors = [];
  for (const a of AZ) if (ROW_LENGTHS[a] !== 25) errors.push(`row ${a}: ${ROW_LENGTHS[a]} words`);
  const seen = new Map();
  for (const [k, w] of Object.entries(DEFAULT_WORDS)) {
    if (!w || !w.trim()) { errors.push(`${k}: empty`); continue; }
    const s = w.toUpperCase().replace(/[^A-Z]/g, '');
    const start = s.startsWith(k[0]) ? 1 : k[0] === 'X' && s.startsWith('EX') ? 2 : 0;
    if (!start) errors.push(`${k}: "${w}" does not start with ${k[0]}`);
    else if (k[1] && !s.slice(start).includes(k[1])) errors.push(`${k}: "${w}" has no ${k[1]}`);
    const low = w.toLowerCase();
    if (seen.has(low)) errors.push(`${k}: "${w}" already used for ${seen.get(low)}`);
    seen.set(low, k);
  }
  if (Object.keys(DEFAULT_WORDS).some(isDouble) || allPairs().some(isDouble) || getWord('AA')) errors.push('a double letter has a word');
  const p = (t) => JSON.stringify([...parseImport(t)]);
  const want = [
    ['AB abs\nAC: ace\nad - a dog\nBA,banana split', '[["AB","abs"],["AC","ace"],["AD","a dog"],["BA","banana split"]]'],
    ['\tA\tB\tC\nA\t\tabs\tace\nB\tbanana\t\t"bc"', '[["AB","abs"],["AC","ace"],["BA","banana"],["BC","\\"bc\\""]]'],
    ['XY\tX-ray yak\n\nnot a pair line here', '[["XY","X-ray yak"]]'],
    ['AA aardvark\nAB abs', '[["AB","abs"]]'],
    ['\tA\tB\nA\taa\tab\nB\tba\tbb', '[["AB","ab"],["BA","ba"]]'],
  ];
  for (const [t, w] of want) if (p(t) !== w) errors.push(`import: ${p(t)} ≠ ${w}`);

  // sync merge: newer stamp wins per word, null = back to the starter word
  const m = (l, st, r) => { const o = mergeWords(l, st, r); return JSON.stringify([o.edits, o.changed, o.push]); };
  const merges = [
    // phone changed AB later → PC takes it; PC's newer AC goes up
    [[{ AB: 'pc', AC: 'mine' }, { AB: 5, AC: 9 }, { AB: { w: 'phone', t: 7 }, AC: { w: 'old', t: 3 } }], [{ AB: 'phone', AC: 'mine' }, true, true]],
    // other device reset AB to the starter word
    [[{ AB: 'pc' }, { AB: 5 }, { AB: { w: null, t: 6 } }], [{}, true, false]],
    // old unstamped edit loses to any cloud change, but is uploaded when the cloud lacks it
    [[{ AB: 'legacy', AC: 'legacy2' }, {}, { AB: { w: 'cloud', t: 2 } }], [{ AB: 'cloud', AC: 'legacy2' }, true, true]],
    // the same on both sides: nothing to do
    [[{ AB: 'x' }, { AB: 4 }, { AB: { w: 'x', t: 4 } }], [{ AB: 'x' }, false, false]],
    // cloud word equal to the starter word is stored as no edit; doubles ignored
    [[{}, {}, { AB: { w: defaultWord('AB'), t: 3 }, AA: { w: 'no', t: 9 } }], [{}, false, false]],
    // empty cloud, local reset stamp still needs uploading
    [[{}, { AB: 3 }, {}], [{}, false, true]],
  ];
  for (const [args, want2] of merges) if (m(...args) !== JSON.stringify(want2)) errors.push(`merge: ${m(...args)} ≠ ${JSON.stringify(want2)}`);

  // trainer: boxes move as described in train.js
  const boxes = (steps) => { let r; for (const [ok, ms] of steps) r = grade(r, ok, ms, 2000); return r.box; };
  const g = [
    [[[true, 900]], 3], // known cold the first time
    [[[true, 3000]], 1], // right but slow the first time
    [[[true, 900], [true, 900], [true, 900], [true, 900]], 5], // tops out at 5
    [[[true, 900], [false, 900]], 0], // a miss drops to 0
    [[[false, 900], [true, 3000]], 1], // slow keeps at least 1
    [[[true, 900], [true, 3000]], 3], // slow keeps the box
  ];
  for (const [steps, want3] of g) if (boxes(steps) !== want3) errors.push(`grade ${JSON.stringify(steps)}: box ${boxes(steps)} ≠ ${want3}`);
  const pool = ['AB', 'AC', 'AD', 'AE'];
  if (pickNext(pool, {}, [], [{ key: 'AD', in: 0 }]) !== 'AD') errors.push('a due missed pair is not asked');
  if (pickNext(pool, {}, ['AB', 'AC'], [], () => 0) !== 'AD') errors.push('a recent pair is asked again');
  const st = { AB: { box: 0 }, AC: { box: 5 } };
  let n0 = 0;
  for (let i = 0; i < 2000; i++) if (pickNext(['AB', 'AC'], st) === 'AB') n0++;
  if (n0 < 1800) errors.push(`missed pair not favoured: ${n0}/2000`);
  return errors;
}
