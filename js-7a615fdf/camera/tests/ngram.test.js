// N-gram move prior (decode/ngram.js, beam.js option `ngram`): off changes nothing, the fast step still equals
// the reference step with it on, and weak evidence for a repeated trigger is decoded with it, not without.
import { test, assert, eq, near, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { BeamDecoder, logTable, hashState } from '../decode/beam.js';
import { NgramPrior, getModel, tokOf, corpusStats } from '../decode/ngram.js';

const tk = (s) => { const m = C.parseMove(s); return tokOf(m.face, m.amount); };
/** Q(next | ctx) with ctx written in time order ("R U" = R then U) */
const q = (model, ctx, next) => model.dist(ctx.split(' ').filter(Boolean).map(tk).reverse())[tk(next)];

test('ngram: corpus model — inside a trigger the next move is likely, with no context it is uniform', () => {
  const m = getModel({ order: 3 });
  assert(q(m, 'R U', "R'") > 0.5, `P(R' | R U) = ${q(m, 'R U', "R'")}`);
  assert(q(m, "R' F R", "F'") > 0.5 || q(m, 'F R', "F'") > 0.1, 'sledgehammer');
  assert(q(m, "L' U'", 'L') > 0.5, `left-hand mirror: P(L | L' U') = ${q(m, "L' U'", 'L')}`);
  assert(q(m, 'R U', 'B2') < 0.01, 'an unrelated move is unlikely inside a trigger');
  near(q(m, '', 'B2'), 1 / 18, 1e-12, 'no context = the base prior');
  for (const ctx of ['', 'R', 'R U', "F R'", 'D2 B']) {
    const d = m.dist(ctx.split(' ').filter(Boolean).map(tk).reverse());
    near(d.reduce((a, b) => a + b, 0), 1, 1e-9, `sums to 1 after "${ctx}"`);
  }
  const st = corpusStats();
  assert(st.algs > 100 && st.tokens > 1000, JSON.stringify(st));
});

test('ngram: context from the history — same-face turns merge, rotations and old moves give no context', () => {
  const ng = new NgramPrior({ order: 3, gapMs: 1000 });
  const node = (face, amount, t, parent = null) => ({ face, amount, t, parent });
  const toks = (k) => NgramPrior.toks(k);
  eq(toks(ng.key(null, 0)), []);
  const h = node('U', 1, 200, node('R', 1, 100));
  eq(toks(ng.key(h, 300)), [tk('U'), tk('R')]);                    // most recent first
  eq(toks(ng.key(node('U', 1, 250, h), 300)), [tk('U2'), tk('R')]);   // U then U = U2
  eq(toks(ng.key(node('U', -1, 250, h), 300)), [tk('R')]);            // U then U' = nothing
  eq(toks(ng.key(node('y', 1, 250, h), 300)), []);                    // rotation: no context
  eq(toks(ng.key(h, 2000)), []);                                      // last move too old
  eq(toks(ng.key(node('F', 1, 1500, h), 1600)), [tk('F')]);           // gap inside the context
  eq(toks(ng.extend(ng.key(h, 300), 'R', -1)), [tk("R'"), tk('U')]);
  eq(toks(ng.extend(ng.key(h, 300), 'M', 1)), []);
});

test('ngram: normalised adjustment keeps P(some move) and only moves mass between moves', () => {
  const dec = new BeamDecoder({ start: C.solved(), ngram: true });
  const obs = { t: 0, L: new Float32Array(54 * 6), vis: new Int16Array(0), pEvent: 0.3, axisP: [0.1, 0.8, 0.1], rotP: 0.01 };
  const { moves } = dec._moveCosts(obs);
  const mv = moves.filter((x) => x.lp > moves[0].lp - 12);
  let lpMax = -Infinity; for (const x of mv) lpMax = Math.max(lpMax, x.lp);
  let sumP = 0; for (const x of mv) sumP += Math.exp(x.lp - lpMax);
  const ng = dec.ng;
  ng.begin(mv, lpMax, sumP);
  eq(ng.adj(0), null, 'no context → no adjustment');
  const key = ng.key({ face: 'U', amount: 1, t: 0, parent: { face: 'R', amount: 1, t: 0, parent: null } }, 0);
  const a = ng.adj(key);
  let z = 0; for (let i = 0; i < mv.length; i++) z += Math.exp(mv[i].lp - lpMax + a[i]);
  near(z / sumP, 1, 1e-9, 'normalised');
  const iRp = mv.findIndex((x) => x.m.face === 'R' && x.m.amount === -1), iB2 = mv.findIndex((x) => x.m.face === 'B' && x.m.amount === 2);
  assert(a[iRp] > 0.5 && a[iB2] < 0, `R' after R U cheaper (${a[iRp]}), B2 dearer (${a[iB2]})`);
});

// Observation stream of a fixed camera (U, R, F visible): one move every gapF frames (60 fps), no motion
// cue at all (the motion head misses fast turns), reads at trust w with misreads persisting runLen frames.
function stream(alg, { gapF = 8, w = 0.3, startRate = 0.03, runLen = 5, seed = 1, cue = false }) {
  const r = rng(seed);
  const moves = C.parseAlg(alg);
  const AX = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };
  const out = [], bad = new Map();
  let s = C.solved();
  const T = 60 + moves.length * gapF + 60;
  for (let f = 0; f < T; f++) {
    const k = (f - 60) / gapF;
    let ev = null;
    if (f >= 60 && Number.isInteger(k) && k < moves.length) { s = C.apply(s, moves[k].face, moves[k].amount); ev = AX[moves[k].face]; }
    const P = new Float32Array(54 * 6), ww = new Float32Array(54);
    for (let j = 0; j < 27; j++) {
      if (bad.has(j)) { const b = bad.get(j); b.left--; if (b.left <= 0) bad.delete(j); }
      else if (r() < startRate) bad.set(j, { c: (s[j] + 1 + Math.floor(r() * 5)) % 6, left: runLen });
      const c = bad.has(j) ? bad.get(j).c : s[j];
      P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + c] = 0.95; ww[j] = w;
    }
    const { L, vis } = logTable(P, ww);
    const axisP = cue && ev !== null ? [0.08, 0.08, 0.08] : null; if (axisP) axisP[ev] = 0.84;
    out.push({ t: f * 16.7, L, vis, pEvent: cue && ev !== null ? 0.3 : 0.02, axisP, rotP: 0.002, t0: null, pDouble: 0 });
  }
  return out;
}
const decode = (obs, opts) => {
  const d = new BeamDecoder({ start: C.solved(), beam: 200, ...opts });
  for (const o of obs) d.step(o);
  return BeamDecoder.path(d.best().hist).map((n) => C.formatMove(n.face, n.amount)).join(' ');
};

test('ngram: off (null / false / absent) decodes exactly as before', () => {
  const obs = stream("R U R' U' F R F' U2 R' D R D'", { w: 0.55, startRate: 0.05, seed: 7, cue: true });
  const mk = (o) => { const d = new BeamDecoder({ start: C.solved(), beam: 120, adapt: true, ...o }); for (const x of obs) d.step(x); return d; };
  const a = mk({}), b = mk({ ngram: null }), c = mk({ ngram: false });
  for (const d of [b, c]) {
    eq(d.ng, null);
    eq(d.hyps.map((h) => [h.key, h.score]), a.hyps.map((h) => [h.key, h.score]));
  }
});

test('ngram: weak evidence for a repeated trigger is decoded with the prior, not without', () => {
  // (R U R' U') ×3 and its left-hand mirror at 7.5 turns/s with no motion cue and a low evidence weight:
  // the colours alone don't pay for 12 moves at ~5.6 nats each; inside a known trigger they do
  for (const alg of ["R U R' U' R U R' U' R U R' U'", "L' U' L U L' U' L U L' U' L U"]) {
    for (const seed of [1, 2, 3]) {
      const obs = stream(alg, { seed });
      const off = decode(obs, { scale: 0.05 }), on = decode(obs, { scale: 0.05, ngram: true });
      eq(on, alg, `with the prior (seed ${seed})`);
      assert(off !== alg, `without the prior it should fail (seed ${seed}), got ${off}`);
    }
  }
});

test('ngram: trigger hazard — a move is due only inside a known sequence, soon after its last move', () => {
  const ng = new NgramPrior({ trig: { p: 0.12, ms: 400, minQ: 0.3 } });
  const mv = [{ m: { face: 'U', amount: -1, kind: 'face' }, lp: -3 }];
  ng.begin(mv, -3, 1, 0.01, 1000 / 60);
  const h = { face: 'U', amount: 1, t: 100, parent: { face: 'R', amount: 1, t: 0, parent: null } };
  const d = ng.due(ng.key(h, 200), h, 200);
  assert(d, 'a move is due after R U');
  near(d.stay, Math.log(1 - 0.12), 1e-12, 'stay');
  near(d.dl, Math.log(0.12 / 0.01), 1e-12, 'move bonus');
  eq(ng.due(ng.key(h, 600), h, 600), null, 'last move too old');
  const odd = { face: 'B', amount: 2, t: 100, parent: { face: 'D', amount: -1, t: 0, parent: null } };
  eq(ng.due(ng.key(odd, 200), odd, 200), null, 'not inside a known sequence');
  ng.begin(mv, -3, 1, 0.3, 1000 / 60);
  eq(ng.due(ng.key(h, 200), h, 200), null, 'the cue already says a move happened');
});

test('ngram: a non-trigger sequence and a no-move stream are not made worse', () => {
  const alg = "B D' L2 F' D B2 L' U2 R F2 D'";
  for (const seed of [1, 2]) {
    const obs = stream(alg, { seed, w: 0.55, cue: true });
    eq(decode(obs, { scale: 0.15, ngram: true }), alg, `random sequence (seed ${seed})`);
    eq(decode(stream('', { seed, w: 0.3, startRate: 0.05 }), { scale: 0.15, ngram: true }), '', `no moves (seed ${seed})`);
  }
});

// as decode.test.js: the fast step must equal the reference step bit for bit, with the prior on
function sameBeams(a, b, label) {
  eq(a.hyps.length, b.hyps.length, label + ' beam size');
  for (let i = 0; i < a.hyps.length; i++) {
    const x = a.hyps[i], y = b.hyps[i];
    if (x.key !== y.key || x.score !== y.score || x.start !== y.start) throw new Error(`${label}: hypothesis ${i} differs (${x.score} vs ${y.score})`);
    const px = BeamDecoder.path(x.hist).map((n) => C.formatMove(n.face, n.amount) + '@' + n.t).join(' ');
    const py = BeamDecoder.path(y.hist).map((n) => C.formatMove(n.face, n.amount) + '@' + n.t).join(' ');
    if (px !== py) throw new Error(`${label}: path ${i} differs: ${px} | ${py}`);
  }
}
test('ngram: fast step = reference step with the prior on (plain, plan, rank, holes, un-normalised, trigger hazard)', () => {
  const alg = "R U R' U' F R F' U2 R' D R D' L' B2";
  for (const variant of ['plain', 'plan', 'rank', 'holes', 'nonorm', 'trig']) {
    let obs = stream(alg, { w: 0.55, startRate: 0.05, seed: 11, cue: true });
    if (variant === 'holes') obs = obs.filter((o, i) => i % 23 > 15 || i < 60);   // frame holes: the bridge has work
    const ngram = variant === 'nonorm' ? { norm: false, w: 1.5 } : variant === 'trig' ? { trig: { p: 0.12, ms: 400, minQ: 0.3 } } : true;
    const mk = () => new BeamDecoder({ start: C.solved(), beam: 120, adapt: true, ngram });
    const a = mk(), b = mk();
    if (variant === 'plan') {
      const keys = new Set(); let s = C.solved();
      for (const m of C.parseAlg(alg)) { s = C.apply(s, m.face, m.amount); keys.add(hashState(s)); }
      a.setPlan(keys); b.setPlan(keys);
    }
    const rank = variant === 'rank' ? (h) => h.score + ((h.key % 7) - 3) * 0.5 : null;
    for (const o of obs) { a.step(o, rank); b._stepRef(o, rank); }
    sameBeams(a, b, variant);
    if (variant === 'holes') assert(a.bridges > 0, 'the bridge ran');
  }
});
