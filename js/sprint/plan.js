// BLD Sprint: the 3BLD + 4BLD plan from 11 Dec 2026 to the comp on 2 Jan 2027, as data.
// No DOM and no storage here: dayPlan(date, ctx) says what a day's session is, given a few
// facts about progress (ctx) that the page works out from the logs.

// Pretoria Clocktahedron Craze 2027, read from the competition's WCIF on 11 Dec 2026.
export const COMP = {
  id: 'PretoriaClocktahedron2027',
  name: 'Pretoria Clocktahedron Craze 2027',
  short: 'Pretoria',
  date: '2027-01-02',
  url: 'https://www.worldcubeassociation.org/competitions/PretoriaClocktahedron2027',
  register: 'https://www.worldcubeassociation.org/competitions/PretoriaClocktahedron2027/register',
  wcif: 'https://www.worldcubeassociation.org/api/v0/competitions/PretoriaClocktahedron2027/wcif/public',
  regCloses: '2027-01-01T10:00:00Z', // 12:00 in South Africa
  checkIn: '08:30–09:00',
  bld3: { event: '333bf', format: 'Best of 5', attempts: 5, limitMs: 20 * 60000, start: '13:30', end: '14:10' },
  bld4: { event: '444bf', format: 'Best of 3', attempts: 3, limitMs: 45 * 60000, start: '08:00', end: '08:50' },
  // FTO's first day as an official event. Cutoff: one of the first two solves under 3:30.
  fto: { event: 'fto', format: 'Average of 5', r1: '11:20', r2: '15:50', cutoffMs: 210000, limitMs: 300000 },
};

// A session that runs past midnight still belongs to the day it started: days turn over at 04:00.
const DAY_SHIFT = 4 * 3600e3;
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (ts = Date.now()) => {
  const d = new Date(ts - DAY_SHIFT);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d.getTime() + DAY_SHIFT); };
export const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400e3);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDay = (k, weekday = true) => { const d = parseDay(k); return `${weekday ? WD[d.getDay()] + ' ' : ''}${d.getDate()} ${MO[d.getMonth()]}`; };
export const weekdayOf = (k) => WD[parseDay(k).getDay()];

export const START = '2026-12-11';
export const END = COMP.date;
export const DAYS = Array.from({ length: daysBetween(START, END) + 1 }, (_, i) => addDays(START, i));

export const WEEKS = [
  { n: 0, from: '2026-12-11', to: '2026-12-11', name: 'Kick-off', points: ['Set up, first letter-pair set, first timed attempts'] },
  { n: 1, from: '2026-12-12', to: '2026-12-18', name: 'Baseline', points: ['Measure your split and success rate', 'Test story vs palace memo', 'First 4BLD attempts'] },
  { n: 2, from: '2026-12-19', to: '2026-12-25', name: 'Volume', points: ['Full daily session', '4BLD attempt every day', 'Fix the top DNF cause', '24–25 Dec: light days'] },
  { n: 3, from: '2026-12-26', to: '2027-01-01', name: 'Comp simulation', points: ['Cold attempts in comp format', '4BLD against the 45:00 limit', 'No new pairs after 29 Dec', '31 Dec–1 Jan: taper'] },
];
export const weekOf = (k) => WEEKS.find((w) => k >= w.from && k <= w.to) || null;

export const GATES = [
  { id: 'g1', date: '2026-12-18', title: 'Memo method locked', sub: 'You know your success rate and split' },
  { id: 'g2', date: '2026-12-25', aim: '2026-12-23', title: 'First 4BLD success', sub: 'Aim for 23 Dec' },
  { id: 'g3', date: COMP.date, title: 'Comp', sub: '3BLD + 4BLD' },
];

// New letter-pair sets per day: one a day, two on Sundays and on the light days, all 24 by 29 Dec.
// From 30 Dec it's review only.
export const NEW_SETS = {
  '2026-12-11': 1, '2026-12-12': 1, '2026-12-13': 2, '2026-12-14': 1, '2026-12-15': 1, '2026-12-16': 1,
  '2026-12-17': 1, '2026-12-18': 1, '2026-12-19': 1, '2026-12-20': 2, '2026-12-21': 1, '2026-12-22': 1,
  '2026-12-23': 1, '2026-12-24': 2, '2026-12-25': 2, '2026-12-26': 1, '2026-12-27': 2, '2026-12-28': 1,
  '2026-12-29': 1,
};
// Delusional track: all 24 by 24 Dec, so the last week is pure speed on pairs you already own.
export const NEW_SETS_DELUSIONAL = {
  '2026-12-11': 1, '2026-12-12': 1, '2026-12-13': 2, '2026-12-14': 2, '2026-12-15': 2, '2026-12-16': 2,
  '2026-12-17': 2, '2026-12-18': 1, '2026-12-19': 2, '2026-12-20': 2, '2026-12-21': 2, '2026-12-22': 2,
  '2026-12-23': 2, '2026-12-24': 1,
};
export const LAST_NEW_SET_DAY = '2026-12-29';
// FTO-first track: one new set every other day, so BLD memo keeps moving on 10 minutes a day.
export const NEW_SETS_FTO = {
  '2026-12-11': 1, '2026-12-12': 1, '2026-12-13': 1, '2026-12-15': 1, '2026-12-17': 1, '2026-12-19': 1,
  '2026-12-21': 1, '2026-12-23': 1, '2026-12-26': 1, '2026-12-28': 1,
};
const setTable = (track) => (track === 'delusional' ? NEW_SETS_DELUSIONAL : track === 'fto' ? NEW_SETS_FTO : NEW_SETS);
export const setsOn = (k, track) => setTable(track)[k] || 0;
// sets you should have learned by the end of day k
export const setsTargetBy = (k, track) => Object.entries(setTable(track)).filter(([d]) => d <= k).reduce((a, [, n]) => a + n, 0);

// ------------------------------------------------------------------ the Delusional track

export const TRACKS = { standard: 'BLD', delusional: 'BLD delusional', fto: 'FTO first' };
// 3BLD attempts a day in total (all blocks together) on the Delusional track
export const DELUSIONAL_VOLUME = (k) => (k < '2026-12-16' ? 8 : 12);
// Checkpoints: miss one and that part of Delusional is off; go for Stretch instead.
export const CHECKPOINTS = [
  { id: 'd1', date: '2026-12-18', ev: '333bf', title: '3BLD on pace', need: ['A success under 2:00', '40%+ success over your last 20', 'Memo method locked'] },
  { id: 'd4', date: '2026-12-20', ev: '444bf', title: 'First 4BLD success', need: ['One 4BLD success (keeps sub-12:00 possible)'] },
  { id: 'd2', date: '2026-12-25', ev: '333bf', title: '3BLD speed', need: ['A success under 1:20', '50%+ success over your last 20', 'All 24 letter-pair sets learned'] },
  { id: 'd3', date: '2026-12-30', ev: '333bf', title: 'Sub-1:00 in reach', need: ['A success under 1:05'] },
];

export const CAUSES = [
  { id: 'memo', label: 'Memo', fix: 'Forgot or mixed up a letter. More memo drills, and say each image once more before blindfolding.' },
  { id: 'exec', label: 'Execution', fix: 'Wrong move, wrong setup or lost your place. More written-memo solves and letter flash on your slowest letters.' },
  { id: 'trace', label: 'Tracing', fix: 'The memo itself was wrong (cycle break, flipped piece). Memo drills: the page checks your trace.' },
  { id: 'parity', label: 'Parity', fix: 'Forgot or mangled parity. Say "parity" out loud at the end of memo when the edge count is odd.' },
  { id: 'other', label: 'Other', fix: 'Mis-scramble, pop, cube rotation. Slow down at the start of execution.' },
];
export const causeLabel = (id) => CAUSES.find((c) => c.id === id)?.label || 'Unknown';

// 3BLD memo-method test (week 1): 10 attempts each, alternating sessions.
export const TEST_N = 10;
export const MEMO_METHODS = { story: 'Story / audio', palace: 'Memory palace', current: 'Your current memo' };
export function testMethodFor(k, counts) {
  const s = counts.story || 0, p = counts.palace || 0;
  if (s >= TEST_N && p >= TEST_N) return null;
  if (s >= TEST_N) return 'palace';
  if (p >= TEST_N) return 'story';
  // alternate by day, starting with story on 13 Dec; a day that falls behind catches up
  const byDay = daysBetween('2026-12-13', k) % 2 === 0 ? 'story' : 'palace';
  if (k >= '2026-12-18') return s <= p ? 'story' : 'palace';
  return byDay;
}

// ------------------------------------------------------------------ blocks

const B = {
  setup: () => ({
    id: 'setup', type: 'setup', title: 'Set up', min: 10,
    what: 'Five minutes of admin so nothing surprises you later.',
    done: 'Every box ticked',
  }),
  pairs: (k, track) => {
    const n = setsOn(k, track);
    return {
      id: 'pairs', type: 'pairs', title: 'Letter pairs', min: 15, newSets: n,
      what: n ? `Today's new set${n > 1 ? 's' : ''}, then a review of the last three sets.` : 'Review only: the last three sets and any pair that is slipping.',
      done: n ? 'Every pair in today\'s set gives its image instantly, and the review is through' : 'The review is through',
    };
  },
  memo: (n, goal) => ({
    id: 'memo', type: 'memo', title: 'Memo drills', min: 15, drills: n, goal,
    what: 'Memo a real scramble on your cube, type the letters back, and the page checks them against the cube. No solving.',
    done: `${n} drills checked${goal ? ` · ${goal}` : ''}`,
  }),
  exec: (written = 1, flash = 1) => ({
    id: 'exec', type: 'exec', title: 'Execution drills', min: 15, written, flash,
    what: 'Solve sighted from a written memo, then a letter-flash round on single targets (OP setups and M-slice cases).',
    done: `${written} written-memo solve${written > 1 ? 's' : ''} and ${flash} flash round${flash > 1 ? 's' : ''}, with no pause between targets`,
  }),
  bld3: (mode, n) => {
    const t = {
      warmup: ['3BLD: first timed attempts', 'Get used to the split timer: tap Space once when memo ends.'],
      baseline: ['3BLD baseline', 'Full attempts with your current memo. This sets your starting success rate and split.'],
      test: ['3BLD memo test', 'Full attempts. Each one tells you which memo to use (story/audio or palace), so the test stays fair.'],
      volume: ['3BLD attempts', 'Full attempts with your locked memo method.'],
      comp: ['3BLD cold round', 'Five attempts in a row like the comp: Best of 5 with 20:00 in total. No warm-up.'],
      easy: ['3BLD confidence', 'Easy attempts at a comfortable pace. Stop after two successes.'],
    }[mode];
    return {
      id: 'bld3', type: 'bld3', event: '333bf', mode, attempts: n, title: t[0], what: t[1],
      min: mode === 'baseline' ? 40 : mode === 'easy' ? 15 : 30,
      done: mode === 'easy' ? 'Two successes (or five attempts)' : `${n} attempts logged, each with its result${mode === 'comp' ? ', inside 20:00 in total' : ''}`,
    };
  },
  bld4: (mode) => ({
    id: 'bld4', type: 'bld4', event: '444bf', mode, attempts: 1,
    title: mode === 'sighted' ? '4BLD sighted run' : mode === 'limit' ? '4BLD vs the comp limit' : '4BLD attempt',
    min: 45,
    what: mode === 'sighted'
      ? 'Memo a 4x4 for real, then execute with your eyes open, checking every letter. This proves your method end to end.'
      : mode === 'limit'
        ? 'One full blind attempt, cold. At the comp 4BLD is the first event of the day (08:00), so do this first. Aim to finish inside 15:00 so all three comp attempts fit in 45:00.'
        : 'One full blind attempt at a calm pace. Log where it broke if it DNFs.',
    done: 'One attempt logged',
  }),
  // Delusional extras: their targets are today's totals, so they're met after the main block's work
  bld3x: (mode, total) => ({
    id: 'bld3x', type: 'bld3', event: '333bf', mode, attempts: total, extra: true, min: 40,
    title: 'Delusional: more 3BLD', what: 'Extra full attempts. Volume is what turns M2/OP into a sub-1:00. Stop if you start DNFing from tiredness.',
    done: `${total} 3BLD attempts today in total`,
  }),
  execx: (written, flash) => ({
    id: 'execx', type: 'exec', written, flash, extra: true, min: 15, title: 'Delusional: speed drills',
    what: 'More letter flash, mostly your slowest letters, plus a written-memo solve at full speed. Every pause between targets costs you the sub-1:00.',
    done: `${written} written-memo solves and ${flash} flash rounds today in total`,
  }),
  // ---- FTO-first track
  fto: (n, mode = 'normal') => ({
    id: 'fto', type: 'fto', event: 'fto', n, mode, min: mode === 'base' ? 35 : 25,
    title: mode === 'base' ? 'FTO baseline' : 'FTO solves',
    what: mode === 'base'
      ? 'Normal solves with WCA inspection, nothing special. This is your starting ao5/ao12/ao25, so the page can show you improving.'
      : 'Timed solves with WCA inspection. Plan the first centre and the first triple in inspection every time, then solve without stopping to look.',
    done: `${n} FTO solves logged here`,
  }),
  ftocomp: () => ({
    id: 'ftocomp', type: 'fto', event: 'fto', n: 5, mode: 'comp', min: 5,
    title: 'FTO cold ao5', what: 'Five solves first thing, no warm-up, like round 1 at the comp. Count this average, not the warmed-up ones.',
    done: 'Five solves logged',
  }),
  ftoalgs: (phase, n) => ({
    id: 'ftoalgs', type: 'ftoalgs', phase, n, min: 20,
    title: phase === 'lbt' ? 'FTO algs: LBT' : phase === 'l3t' ? 'FTO algs: 1L3T' : 'FTO algs: recap',
    what: phase === 'lbt'
      ? 'Learn the next algorithmic LBT cases in the study order on the FTO Algs page (essentials first), and tick them as learned there.'
      : phase === 'l3t'
        ? 'Add the next few 1L3T cases in Canyon\'s order (T/TCP, then X & Y, O…) to your selection, then drill them in the built-in trainer.'
        : 'No new algs before the comp. Recap your selected 1L3T cases in the trainer so they stay automatic.',
    done: phase === 'lbt' ? `${n} more LBT cases ticked as learned today` : `${n} trainer reps today`,
  }),
  gate1: () => ({
    id: 'gate1', type: 'gate1', title: 'Gate: lock your 3BLD memo', min: 5,
    what: 'Look at the story vs palace results and lock the method with the higher success rate (tie: the faster one).',
    done: 'Method locked',
  }),
};

/**
 * What day k's session is.
 * ctx: { light (bool, chosen by you), locked (memo method or null), testDone (both methods at 10),
 *        focus (cause id from the previous week, or null) }
 * Returns { k, kind, week, title, note, blocks }
 */
export function dayPlan(k, ctx = {}) {
  const week = weekOf(k);
  const out = { k, week, kind: 'normal', title: '', note: '', blocks: [] };
  if (k < START) { out.kind = 'before'; out.title = 'Before the sprint'; return out; }
  if (k === COMP.date) { out.kind = 'comp'; out.title = 'Comp day'; return out; }
  if (k > COMP.date) { out.kind = 'after'; out.title = 'After the comp'; return out; }

  const memoGoal = week.n >= 2 ? (ctx.track === 'delusional' ? 'memo under 30 s' : 'memo under 40 s') : '';
  const focus = ctx.focus;
  const memoFocus = focus === 'memo' || focus === 'trace';
  const execFocus = focus === 'exec' || focus === 'parity';
  const memo = (n) => { const b = B.memo(memoFocus && week.n >= 2 ? n + 2 : n, memoGoal); if (memoFocus && week.n >= 2) b.min += 10; return b; };
  const exec = () => { const b = execFocus && week.n >= 2 ? B.exec(2, 2) : B.exec(); if (execFocus && week.n >= 2) b.min += 10; return b; };

  const light = ctx.light || k === '2026-12-24' || k === '2026-12-25';
  const track = ctx.track;
  if (track === 'fto' && k >= '2026-12-13') return ftoDay(k, ctx, out, light);
  const del = track === 'delusional';
  // Delusional extras go after a normal day's session (not light days, kick-off, taper or comp day)
  const extras = (o) => {
    if (!del || k < '2026-12-13') return o;
    const main = o.blocks.find((b) => b.id === 'bld3');
    const ex = o.blocks.find((b) => b.id === 'exec');
    const mode = main && main.mode !== 'comp' ? main.mode : 'volume';
    o.blocks.push(B.bld3x(mode, Math.max(DELUSIONAL_VOLUME(k), (main?.attempts || 0) + 4)));
    if (ex) o.blocks.push(B.execx(ex.written + 1, ex.flash + 2));
    o.note += ' Delusional track: two extra blocks at the end.';
    return o;
  };
  if (k === START) {
    out.kind = 'kickoff';
    out.title = 'Kick-off';
    out.note = 'A short first session so tomorrow starts with everything working.';
    out.blocks = [B.setup(), B.pairs(k, track), B.memo(2), B.bld3('warmup', 3)];
    return out;
  }
  if (k >= '2026-12-31') {
    out.kind = 'taper';
    out.title = k === '2027-01-01' ? 'Taper · early night' : 'Taper';
    out.note = k === '2027-01-01'
      ? 'Short and easy. Pack your blindfold and go to bed early: 4BLD starts at 08:00 tomorrow.'
      : 'Short session. Confidence, not volume.';
    out.blocks = [B.pairs(k, track), B.memo(2), B.bld3('easy', 5)];
    return out;
  }
  if (light) {
    out.kind = 'light';
    out.title = k === '2026-12-24' || k === '2026-12-25' ? 'Light day' : 'Light day (your choice)';
    out.note = 'Letter pairs and memo drills only. No load on your wrists, memo still moves forward.';
    out.blocks = [B.pairs(k, track), B.memo(3)];
    return out;
  }

  if (week.n === 1) {
    out.title = `Week 1 · ${week.name}`;
    if (k === '2026-12-12') {
      out.title += ' · day 1';
      out.note = 'Day 1 job: find your own split. Ten honest attempts, then prove your 4BLD method sighted.';
      out.blocks = [B.pairs(k, track), B.memo(3), B.exec(), B.bld3('baseline', 10), B.bld4('sighted')];
      return out;
    }
    const fourDay = ['2026-12-13', '2026-12-15', '2026-12-17'].includes(k);
    out.blocks = [B.pairs(k, track), B.memo(3), exec(), B.bld3(ctx.locked || ctx.testDone ? 'volume' : 'test', 4)];
    if (fourDay) out.blocks.push(B.bld4('full'));
    if (k === '2026-12-18' || (ctx.testDone && !ctx.locked)) out.blocks.push(B.gate1());
    out.note = k === '2026-12-18'
      ? 'Gate day: finish the memo test and lock the winner.'
      : 'The memo test: the attempt block tells you which memo to use each time.';
    return extras(out);
  }

  if (week.n === 2) {
    out.title = `Week 2 · ${week.name}`;
    const stillTesting = !ctx.locked && !ctx.testDone && k <= '2026-12-20';
    out.blocks = [B.pairs(k, track), memo(3), exec(), B.bld3(stillTesting ? 'test' : 'volume', 6), B.bld4('full')];
    if (ctx.testDone && !ctx.locked) out.blocks.push(B.gate1());
    out.note = stillTesting
      ? 'Gate 1 is still open: the first two days of this week finish the memo test.'
      : k === '2026-12-23' ? 'Aim: your first 4BLD success today.' : 'Full session, 4BLD every day.';
    return extras(out);
  }

  // week 3: comp simulation. Both BLD events go first, cold, like the comp (4BLD is the day's first event).
  out.kind = 'compsim';
  out.title = `Week 3 · ${week.name}`;
  out.note = k === '2026-12-30'
    ? 'No new letter pairs from today: review only.'
    : 'Do the two BLD blocks first, before any drills: the comp gives you no warm-up.';
  out.blocks = [B.bld4('limit'), B.bld3('comp', 5), B.pairs(k, track), memo(3), exec()];
  if (ctx.testDone && !ctx.locked) out.blocks.push(B.gate1());
  return extras(out);
}

// The FTO-first track (chosen 13 Dec): FTO is the main work; BLD gets a small daily slot aimed at one
// success each, and a 4BLD attempt every third day.
function ftoDay(k, ctx, out, light) {
  const week = weekOf(k);
  const fourDay = ['2026-12-14', '2026-12-17', '2026-12-20', '2026-12-23', '2026-12-26', '2026-12-29'].includes(k);
  const algs = k <= '2026-12-19' ? B.ftoalgs('lbt', 3) : k <= '2026-12-27' ? B.ftoalgs('l3t', 40) : B.ftoalgs('recap', 30);
  const pairs = B.pairs(k, 'fto');
  pairs.min = 10;
  if (k >= '2026-12-31') {
    out.kind = 'taper';
    out.title = k === '2027-01-01' ? 'Taper · early night' : 'Taper';
    out.note = k === '2027-01-01'
      ? 'Short and easy. Pack your blindfold and go to bed early: 4BLD starts at 08:00 tomorrow, FTO round 1 at 11:20.'
      : 'Short session. Confidence, not volume.';
    out.blocks = [B.ftocomp(), B.fto(12), B.bld3('easy', 5)];
    return out;
  }
  if (light) {
    out.kind = 'light';
    out.title = k === '2026-12-24' || k === '2026-12-25' ? 'Light day' : 'Light day (your choice)';
    out.note = 'Solves and a letter-pair review. No new algs, no BLD attempts.';
    out.blocks = [B.fto(12), pairs];
    return out;
  }
  const bld3 = B.bld3('volume', 3);
  bld3.min = 15;
  bld3.what = 'Three full attempts at a calm pace. One success at the comp is the goal, so accuracy beats speed.';
  if (week.n === 3) {
    out.kind = 'compsim';
    out.title = `Week 3 · comp simulation`;
    out.note = 'Cold first: the comp gives you no warm-up.';
    const cold3 = k === '2026-12-27' || k === '2026-12-30';
    out.blocks = [...(fourDay ? [B.bld4('limit')] : []), B.ftocomp(), algs, B.fto(20), pairs, cold3 ? B.bld3('comp', 5) : bld3];
    return out;
  }
  out.title = `Week ${week.n} · FTO first`;
  const base = k === '2026-12-13';
  out.note = base
    ? 'Day 1 of FTO first: get your baseline today, then start on the LBT algs.'
    : k <= '2026-12-19' ? 'LBT week: new algs every day, then solves to use them.' : '1L3T weeks: a few new cases a day, drilled until automatic.';
  out.blocks = [algs, base ? B.fto(25, 'base') : B.fto(25), pairs, bld3, ...(fourDay ? [B.bld4('full')] : [])];
  return out;
}

// The goal ladder from the plan doc.
export const GOALS = [
  { id: 'p3', label: '3BLD in practice', levels: ['50% success over your last 20 attempts', 'Consistent sub-1:30 successes', 'Sub-1:00 single'] },
  { id: 'c3', label: '3BLD at the comp', levels: ['One success', 'Sub-1:30 success', 'Sub-1:15 success'] },
  { id: 'p4', label: '4BLD in practice', levels: ['First success by 23 Dec', 'Two successes', 'Sub-12:00 success'] },
  { id: 'c4', label: '4BLD at the comp', levels: ['A finished attempt inside 45:00', 'An official success', 'Sub-10:00 official success'] },
];
// FTO rows (estimates from your ~25 s ao100 in November)
export const FTO_GOALS = [
  { id: 'pf', label: 'FTO in practice', levels: ['Sub-25 ao50', 'Sub-22 ao50', 'Sub-19 ao12'] },
  { id: 'cf', label: 'FTO at the comp', levels: ['Sub-25 official average', 'Sub-22 official average', 'Sub-19 official average'] },
];
export const LEVELS = ['Solid', 'Stretch', 'Delusional'];

export const RULES = [
  ['No method changes before the comp.', 'Stay on M2/OP (and U2/r2/OP for 4BLD) until 2 Jan. 3-style comes after.'],
  ['Success beats speed.', 'A slow success ranks you; a fast DNF doesn\'t. Every attempt gets logged.'],
  ['Choose the 3BLD memo method by 18 Dec, using data.', '10 attempts with story/audio, 10 with the palace. Higher success rate wins; a tie goes to the faster one.'],
  ['Use the memory palace for 4BLD.', 'Story/audio won\'t hold 50–60 letters through a long solve. The palace already got you 4/5 in multi-blind. Use a different route for 4BLD than for 3BLD.'],
  ['Give every DNF a cause.', 'Memo, execution, tracing or parity. The page puts extra drill time on the week\'s top cause.'],
  ['One letter-pair set a day.', 'Two on Sundays and light days. All 24 by 29 Dec, review only after that.'],
  ['Stop when you\'re fried.', 'Tired attempts teach you to DNF. Two sharp hours beat four foggy ones. "Stop for today" is always fine.'],
];

export const COMP_DAY = [
  ['Before 08:00', 'Arrive early. 4BLD is the first event of the day (08:00–08:50), before check-in even closes. If you want to use your own blindfold, ask the Delegate before the event starts.'],
  ['4BLD (Best of 3, 45:00 in total)', 'One calm attempt at practice pace. Don\'t chase a time. All three attempts share 45:00, so if attempt 1 takes over 22:30 you won\'t get a third. Finishing an attempt already covers your side of the bet.'],
  ['FTO round 1 (Average of 5), 11:20', 'FTO\'s first official results anywhere. Cutoff: one of your first two solves under 3:30, so just solve normally. Plan the first centre and first triple in inspection, as you do in practice. Time limit 5:00.'],
  ['3BLD (Best of 5, 20:00 in total), 13:30', 'Attempt 1 is your safe one: memo at a comfortable pace and run through the letters once before the blindfold goes on. If it succeeds, go at practice speed for the rest. If it DNFs, stay in safe mode until you bank one. Five attempts at ~2:30 is 12:30, well inside 20:00.'],
  ['FTO round 2, 15:50', 'If you get through, same routine. A clean average beats chasing a single.'],
  ['Keep the palace clean', 'Use a different route for 4BLD than for 3BLD, so the morning\'s images don\'t bleed into the afternoon.'],
  ['Between attempts', 'Don\'t replay the last memo. Drink some water, reset, memo fresh.'],
];
