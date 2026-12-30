import { test, eq } from './harness.js';
import { SolveTimer } from '../app/solvetimer.js';

const run = (tm, events) => { for (const [k, t] of events) { if (k === 'd') tm.down(t); else if (k === 'u') tm.up(t); else if (k === 'p') tm.poll(t); else tm.cancel(t); } return tm; };

test('timer: hold ≥ 300 ms then release starts; any key stops; time from the key events', () => {
  const tm = run(new SolveTimer(), [['d', 1000], ['p', 1310], ['u', 1350], ['d', 9871.4]]);
  eq([tm.phase, tm.ms()], ['done', 8521]);
});

test('timer: a short tap does not start', () => {
  const tm = run(new SolveTimer(), [['d', 1000], ['p', 1200], ['u', 1250]]);
  eq(tm.phase, 'idle');
});

test('timer: inspection (off by default) — first hold starts inspection, second starts the solve', () => {
  const tm = run(new SolveTimer({ inspection: true }), [['d', 0], ['p', 400], ['u', 450], ['p', 5000], ['d', 9000], ['p', 9400], ['u', 9500], ['d', 20500]]);
  eq([tm.phase, tm.ms(), tm.flags], ['done', 11000, []]);
});

test('timer: inspection overtime is flagged, never penalised', () => {
  const a = run(new SolveTimer({ inspection: true }), [['d', 0], ['p', 400], ['u', 400], ['p', 15900], ['d', 16000], ['p', 16400], ['u', 16400], ['d', 26400]]);
  eq([a.ms(), a.flags], [10000, ['inspection over 15 s (WCA: +2)']]);
  const b = run(new SolveTimer({ inspection: true }), [['d', 0], ['p', 400], ['u', 400], ['p', 16000], ['p', 17600], ['d', 18000], ['p', 18400], ['u', 18400], ['d', 28400]]);
  eq(b.flags, ['inspection over 15 s (WCA: +2)', 'inspection over 17 s (WCA: DNF)']);
});

test('timer: Escape cancels holding and inspection, not a running solve', () => {
  const tm = run(new SolveTimer({ inspection: true }), [['d', 0], ['p', 400], ['u', 400], ['c', 2000]]);
  eq(tm.phase, 'idle');
  const s = run(new SolveTimer(), [['d', 0], ['p', 400], ['u', 400], ['c', 2000]]);
  eq(s.phase, 'solving');
});
