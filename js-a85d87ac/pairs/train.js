// Letter-pair trainer logic (no DOM): which pairs are in play, how each pair is doing, and
// which one to ask next. Two modes, each with its own progress:
//   recall  = see the letters, think of the word (memo)
//   reverse = see the word, type the letters (execution)
// Each pair sits in a box 0…5 (Leitner style): a miss sends it to 0, a quick right answer moves
// it up one, a slow right answer keeps it where it is (at least 1). Lower boxes come up more.

export const MODES = ['recall', 'reverse'];
export const TOP = 5;
export const LEARNED = 4; // box from which a pair counts as learned
// chance weight per box; a pair never asked sits between box 1 and box 2
const BOX_W = [16, 6, 3, 1.4, 0.6, 0.25];
const NEW_W = 4;
const RECENT = 8; // no pair twice within this many questions (when the pool is big enough)

export const blankStats = () => ({ recall: {}, reverse: {} });

// one answer: ok = right, ms = time to answer, slowMs = limit for "quick"
export function grade(rec, ok, ms, slowMs) {
  const r = rec ? { ...rec } : { n: 0, miss: 0, box: null, ms: [] };
  const first = r.box === null || r.box === undefined;
  r.n += 1;
  r.ms = [...(r.ms || []), Math.round(ms)].slice(-5);
  r.last = Date.now();
  if (!ok) { r.miss += 1; r.box = 0; return r; }
  const quick = ms <= slowMs;
  // a pair you already know cold the first time skips the low boxes
  if (first) r.box = quick ? 3 : 1;
  else r.box = quick ? Math.min(TOP, r.box + 1) : Math.max(1, r.box);
  return r;
}

export const weight = (rec) => (!rec || rec.box === null || rec.box === undefined ? NEW_W : BOX_W[rec.box]);
export const avgMs = (rec) => (rec && rec.ms && rec.ms.length ? rec.ms.reduce((a, b) => a + b, 0) / rec.ms.length : null);

// pick the next pair. pool: keys; stats: {key: rec}; recent: keys asked lately (newest last);
// forced: keys that must come back soon, as [{key, in}] (in = questions to wait)
export function pickNext(pool, stats, recent = [], forced = [], rand = Math.random) {
  if (!pool.length) return null;
  const inPool = new Set(pool);
  const due = forced.find((f) => f.in <= 0 && inPool.has(f.key));
  if (due) return due.key;
  const block = new Set(recent.slice(-Math.min(RECENT, Math.floor(pool.length / 2))));
  let cands = pool.filter((k) => !block.has(k));
  if (!cands.length) cands = pool;
  const w = cands.map((k) => weight(stats[k]));
  let x = rand() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cands.length; i++) if ((x -= w[i]) < 0) return cands[i];
  return cands[cands.length - 1];
}

// chance of each pair coming up next (ignoring the recent/forced rules)
export function chances(pool, stats) {
  const w = pool.map((k) => weight(stats[k]));
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return pool.map((k, i) => ({ key: k, p: w[i] / sum }));
}

// how a set of pairs is doing: counts per box, never asked, learned
export function summary(pool, stats) {
  const boxes = Array(TOP + 1).fill(0);
  let fresh = 0;
  for (const k of pool) {
    const r = stats[k];
    if (!r || r.box === null || r.box === undefined) fresh++;
    else boxes[r.box]++;
  }
  return { boxes, fresh, learned: boxes.slice(LEARNED).reduce((a, b) => a + b, 0), total: pool.length };
}

// the pairs that need work most: missed share first, then slowness
export function hardest(pool, stats, n = 12) {
  return pool
    .map((k) => ({ key: k, r: stats[k] }))
    .filter(({ r }) => r && r.n)
    .map(({ key, r }) => ({ key, r, missRate: r.miss / r.n, avg: avgMs(r) }))
    .filter((x) => x.r.box < LEARNED)
    .sort((a, b) => a.r.box - b.r.box || b.missRate - a.missRate || b.avg - a.avg)
    .slice(0, n);
}

// letters typed in "leave out" → set of capital letters
export const parseLetters = (s) => new Set([...String(s || '').toUpperCase()].filter((c) => /\p{L}/u.test(c)));
