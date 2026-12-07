import { test, eq, assert } from './harness.js';
import { reportStats, shortStep } from '../app/livereport.js';
import { ColourAdapter, CENTRE_SLOTS } from '../track/colouradapt.js';
import { ColourModel, priorSamples } from '../track/colour.js';
import { _internal as Q } from '../app/cube3d.js';

test('report: turns, best second, pauses and rhythm bins from a timeline', () => {
  const tl = [
    { m: 'y', t0: -400, t1: -300, step: 'inspection' },
    // 5 turns in the first 0.5 s, a 1.2 s pause, then 3 more, then a rotation (not a turn)
    ...[0, 1, 2, 3, 4].map((i) => ({ m: 'R', t0: 50 + i * 90, t1: 120 + i * 90, step: 'cross (white)' })),
    ...[0, 1, 2].map((i) => ({ m: 'U', t0: 1700 + i * 100, t1: 1780 + i * 100, step: 'F2L 1 (red-green)' })),
    { m: 'y', t0: 2100, t1: 2200, step: 'F2L 1 (red-green)' },
  ];
  const rec = { timeline: tl, steps: [{ label: 'cross (white)', time: 480, stm: 5, tps: 10.4 }, { label: 'F2L 1 (red-green)', time: 1500, stm: 3, tps: 2 }] };
  const st = reportStats(rec, 2500);
  eq([st.n, st.peak], [8, 5]);
  eq(st.pauses.map((p) => [p.t0, p.t1]), [[480, 1700]]);
  eq(st.bins, [5, 0, 0, 3, 0]);   // by end time, per half second (the rotation is not a turn)
  eq(st.marks.map((m) => m.label), ['cross', 'F2L 1']);
  // live: an open pause at the end, and the unfinished step named for what you're doing
  const live = reportStats({ timeline: tl, steps: [...rec.steps, { label: 'unrecognised (F2L not finished)', time: 0, stm: 0, tps: 0 }] }, 3100, { live: true });
  assert(live.pauses.at(-1).open, 'open pause while solving');
  eq(live.steps.at(-1).label, 'next F2L pair — in progress');
  eq([shortStep('OLL 21 (H)'), shortStep('xcross (white, red-green)'), shortStep('PLL Gd'), shortStep('F2L 3+4 (a, b)')], ['OLL', 'xcross', 'PLL', 'F2L 3+4']);
});

test('colour adapter: follows a lighting drift from the centres, ignores a centre that disagrees', () => {
  const model = new ColourModel(priorSamples());
  const ad = new ColourAdapter(model);
  const g = (c) => model.g[c].mean;
  const slot = Uint8Array.from({ length: 54 }, (_, i) => i);
  const centres = [0, 1, 2, 3, 4, 5];
  // every centre reads 20 units darker than calibrated
  const reads = new Array(54).fill(null);
  CENTRE_SLOTS.forEach((j, f) => { const m = g(f); reads[j] = { lab: [m[0] - 20, m[1], m[2]], n: 30 }; });
  for (let k = 0; k < 8; k++) ad.update(reads, slot, centres);
  const s = ad.shifts();
  assert(Math.abs(s[0][0] - -9) < 0.5, `half the shift learnt: ${s[0][0]}`);
  // a darkened red sticker now reads red under the adapted model
  const p = ad.classify([g(1)[0] - 20, g(1)[1], g(1)[2]]);
  assert(p[1] > 0.9, `red ${p[1]}`);
  // guard: the tracked state says the F centre is green, but it reads plainly white (mid wide move)
  const ad2 = new ColourAdapter(model);
  const r2 = new Array(54).fill(null);
  r2[CENTRE_SLOTS[2]] = { lab: g(0).slice(), n: 30 };
  ad2.update(r2, slot, centres);
  eq(ad2.shift[2], null, 'no shift learnt from a centre that is clearly another colour');
});

test('3D cube: rotation ↔ quaternion round trip, slerp stays a unit rotation', () => {
  const R = [0, -1, 0, 1, 0, 0, 0, 0, 1];   // 90° about z
  const q = Q.quatFrom(R), back = Q.matFrom(q);
  assert(back.every((v, i) => Math.abs(v - R[i]) < 1e-9), JSON.stringify(back));
  const h = Q.slerp([1, 0, 0, 0], q, 0.5);
  assert(Math.abs(Math.hypot(...h) - 1) < 1e-9 && Math.abs(Math.acos(h[0]) * 2 * 180 / Math.PI - 45) < 1e-6, JSON.stringify(h));
});
