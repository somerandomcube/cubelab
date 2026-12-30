// Self-test for the 4x4 BLD engine. Run in the browser console:
//   (await import('/js/bld4/selftest.js')).checkTables()      → [] when every alg is right
//   await (await import('/js/bld4/selftest.js')).run(20)      → random solves, all methods
//   await (await import('/js/bld4/selftest.js')).crossCheck(10) → replay in cubing.js
//   await (await import('/js/bld4/selftest.js')).coverage()   → every 3-cycle / parity case

import { expand, permOf, compose, samePerm, applyMoves, identity, format, keyOf, MOVE_PERM } from './cube.js';
import { TYPE, PIECE, slotOf, aligned, piecesOf, stickerName, speffzOrder, COLOR_LIST, OPPOSITE, HAND } from './pieces.js';
import {
  R2_NOAH, R2_WIKI, R2_MINE, U2_CENTRES, PARITY, PARITY_STD, OROZCO_CORNERS, tau, findAlg, findParity, sameUpToCentres, withoutCentres,
} from './algbank.js';
import { solveBLD, METHODS, SWAP, swapFor, TYPES, defaultHelper, planOP, ALL_ROTATIONS } from './methods.js';
import { loadCubing } from '../vendor.js';

const S = slotOf;

export function checkTables() {
  const errors = [];
  for (const [m, name, table] of [['r2', 'mine', R2_MINE], ['r2', 'noah', R2_NOAH], ['r2', 'wiki', R2_WIKI], ['u2', 'noah', U2_CENTRES]]) {
    const sw = SWAP[m];
    if (Object.keys(table).length !== 23) errors.push(`${m} ${name}: ${Object.keys(table).length} targets`);
    for (const [n, alg] of Object.entries(table)) {
      if (!samePerm(permOf(expand(alg)), compose(tau(sw.b, S(n)), sw.sigma))) errors.push(`${m} ${name} ${n}: ${alg}`);
    }
  }
  for (const n of METHODS.x.u2.buffers) {
    const sw = swapFor('u2', S(n));
    for (const [set, table] of Object.entries(sw.tables)) {
      const entries = Object.entries(table);
      if (entries.length !== 23) errors.push(`u2 ${n} ${set}: ${entries.length} targets`);
      for (const [t, alg] of entries) {
        if (!samePerm(permOf(expand(alg)), compose(tau(S(n), S(t)), sw.sigma))) errors.push(`u2 ${n} ${set} ${t}: ${alg}`);
      }
    }
  }
  const dedge = compose(tau(S('UBl'), S('ULf')), tau(S('BUr'), S('LUb')));
  const want = [tau(S('FDr'), S('BUr')), tau(S('UFr'), S('BUr')), dedge, tau(S('UFR'), S('UBR'))];
  PARITY_STD.forEach(({ notation }, i) => {
    if (!sameUpToCentres(permOf(expand(notation)), want[i])) errors.push(`parity ${notation}`);
  });
  for (const { notation } of PARITY) {
    const p = permOf(expand(notation));
    if (!sameUpToCentres(p, withoutCentres(p))) errors.push(`parity moves centres off their faces: ${notation}`);
  }
  for (let i = 0; i < 96; i++) for (const p of Object.values(MOVE_PERM)) if (HAND[p[i]] !== HAND[i]) { errors.push('hand'); break; }
  return errors;
}

// how many of the 3x3 Orozco corner algs carry over unchanged
export function orozcoCarried() {
  const out = [];
  for (const [n, alg] of Object.entries(OROZCO_CORNERS)) {
    const p = permOf(expand(alg));
    if (!samePerm(p, compose(tau(S('UFR'), S('UBR')), tau(S('UFR'), S(n))))) out.push(n);
  }
  return { notCarried: out };
}

const pause = () => new Promise((r) => setTimeout(r, 0));

// Every 3-cycle from the given buffers and every parity case must have an algorithm.
export async function coverage({ buffers = { x: ['Ubl', 'Ubr'], w: ['UFr', 'DFr'], c: ['UFR', 'UBL'] } } = {}) {
  const out = { missing: [], stats: {} };
  for (const t of TYPES) for (const name of buffers[t]) {
    const b = S(name);
    const hand = HAND[b] || 'right';
    const slots = speffzOrder(t, hand).filter((s) => PIECE[s] !== PIECE[b]);
    let n = 0, len = 0, max = 0, worst = '';
    const t0 = performance.now();
    for (const a of slots) {
      for (const c of slots) {
        if (a === c) continue;
        const want = compose(tau(b, a), tau(b, c));
        if (keyOf(want) === '') continue;
        const r = findAlg(want);
        if (!r) { out.missing.push(`${name}-${stickerName(a)}-${stickerName(c)}`); continue; }
        if (!samePerm(permOf(r.moves), want)) out.missing.push('WRONG ' + stickerName(a) + stickerName(c));
        n++; len += r.moves.length;
        if (r.moves.length > max) { max = r.moves.length; worst = `${stickerName(a)}-${stickerName(c)}: ${format(r.moves)}`; }
      }
      await pause();
    }
    out.stats[`${t} ${name}`] = { n, mean: +(len / n).toFixed(2), max, worst, ms: Math.round(performance.now() - t0) };
  }
  return out;
}

export async function parityCoverage() {
  const out = { wingSwaps: 0, cornerSwaps: 0, dedges: 0, missing: [] };
  const ws = speffzOrder('w', 'right');
  for (let i = 0; i < 24; i++) {
    for (let j = i + 1; j < 24; j++) {
      const want = tau(ws[i], ws[j]);
      const r = findParity(want);
      if (!r || !sameUpToCentres(permOf(r.moves), want)) out.missing.push(`w ${stickerName(ws[i])} ${stickerName(ws[j])}`);
      else out.wingSwaps++;
    }
    await pause();
  }
  for (const b of speffzOrder('c').slice(0, 24)) {
    for (const h of speffzOrder('c')) {
      if (PIECE[h] <= PIECE[b]) continue;
      const want = tau(b, h);
      const r = findParity(want);
      if (!r || !sameUpToCentres(permOf(r.moves), want)) out.missing.push(`c ${stickerName(b)} ${stickerName(h)}`);
      else out.cornerSwaps++;
    }
    await pause();
  }
  return out;
}

// Old Pochmann wings: every target needs a setup
export function opWings() {
  const b = S('URf');
  const out = {};
  for (const hand of ['right', 'left']) {
    const buf = hand === 'right' ? aligned(S('URb'))[1] : S('URb');
    const h = permOf(expand("R U R' U' R' F R2 U' R' U' R U R' F'"))[buf];
    const plan = planOP('w', buf, h);
    const list = speffzOrder('w', hand).filter((s) => PIECE[s] !== PIECE[buf]);
    out[hand] = {
      missing: list.filter((s) => s !== h && !plan.setups.has(s)).map(stickerName),
      setups: list.map((s) => `${stickerName(s)}: ${s === h ? '-' : plan.setups.get(s) ? format(plan.setups.get(s).moves) : '?'}`),
    };
  }
  return out;
}

// ---- random scrambles

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

export function randomScramble(n = 44) {
  const out = [];
  let last = '';
  while (out.length < n) {
    const f = pick(['U', 'D', 'R', 'L', 'F', 'B']);
    if (f === last) continue;
    last = f;
    out.push(f + (rnd() < 0.5 && 'URF'.includes(f) ? 'w' : '') + pick(['', "'", '2']));
  }
  if (rnd() < 0.7) out.push(pick(['3Rw', '3Rw2', "3Rw'", '3Fw', "3Fw'"]));
  if (rnd() < 0.7) out.push(pick(['3Uw', '3Uw2', "3Uw'"]));
  return out.join(' ');
}

function randomHold() {
  const top = pick(COLOR_LIST);
  const front = pick(COLOR_LIST.filter((c) => c !== top && c !== OPPOSITE[top]));
  return { top, front };
}

function cfgFor(type, method, custom, hand) {
  const meta = METHODS[type][method];
  let buffer = S(meta.buffer);
  if (custom && !meta.fixed) buffer = meta.buffers ? S(pick(meta.buffers)) : pick(speffzOrder(type, hand));
  const helper = meta.fixed || !custom ? S(meta.helper) : defaultHelper(type, method, buffer);
  return { method, buffer, helper, anyOrientation: type === 'c' && method === 'eka' && rnd() < 0.5, set: pick(['mine', 'noah', 'wiki']) };
}

const ORDERS = [['x', 'w', 'c'], ['x', 'c', 'w'], ['w', 'x', 'c'], ['w', 'c', 'x'], ['c', 'x', 'w'], ['c', 'w', 'x']];

export function randomConfig(methods, { custom = false, order = null } = {}) {
  const hand = pick(['left', 'right']);
  const config = {
    scramble: randomScramble(), scrOri: { top: 'white', front: 'green' }, hand, smart: rnd() < 0.5,
    hold: rnd() < 0.5 ? { top: 'white', front: 'green' } : randomHold(),
    rotation: pick(['scr', 'centres', 'letters', ...ALL_ROTATIONS.slice(0, 6)]),
    order: order || pick(ORDERS),
  };
  for (const t of TYPES) config[t] = cfgFor(t, methods[t], custom, hand);
  return config;
}

// the same letter twice in a row: must never come up (js/pairs leaves AA, BB … out)
const doubled = (targets) => targets.some((x, i) => i > 0 && x === targets[i - 1]);

// n random configurations per method combination
export async function run(n = 1, { custom = false, sd = 12345, only = null } = {}) {
  seed = sd;
  const t0 = performance.now();
  const stats = { tableErrors: checkTables(), solves: 0, parity: { w: 0, c: 0 }, failures: [], moves: {}, letters: {} };
  for (const x of Object.keys(METHODS.x)) for (const w of Object.keys(METHODS.w)) for (const c of Object.keys(METHODS.c)) {
    const combo = `${x}/${w}/${c}`;
    if (only && !only.test(combo)) continue;
    for (let k = 0; k < n; k++) {
      const config = randomConfig({ x, w, c }, { custom });
      try {
        const r = solveBLD(config);
        stats.solves++;
        if (!r.verified) stats.failures.push({ combo, config, why: 'not solved' });
        for (const t of TYPES) {
          if (doubled(r.parts[t].targets)) stats.failures.push({ combo, config, why: 'double letter' });
          if (r.parts[t].cancelled != null) stats.cancelled = (stats.cancelled || 0) + 1;
        }
        for (const t of ['w', 'c']) if (r.parts[t].odd) stats.parity[t]++;
        stats.moves[combo] = (stats.moves[combo] || 0) + r.allMoves.length / n;
      } catch (e) {
        stats.failures.push({ combo, why: e.message, order: config.order.join(''), hand: config.hand, b: TYPES.map((t) => stickerName(config[t].buffer)).join() });
      }
    }
    await pause();
  }
  stats.moves = Object.fromEntries(Object.entries(stats.moves).map(([k, v]) => [k, Math.round(v)]));
  stats.ms = Math.round(performance.now() - t0);
  return stats;
}

// Independent check: replay scramble + rotation + solution in cubing.js and look for a solved cube.
export async function crossCheck(n = 10, { sd = 777 } = {}) {
  seed = sd;
  const { puzzles } = await loadCubing('puzzles');
  const kp = await puzzles['4x4x4'].kpuzzle();
  const out = { ok: 0, bad: [] };
  for (let k = 0; k < n; k++) {
    const m = { x: pick(Object.keys(METHODS.x)), w: pick(Object.keys(METHODS.w)), c: pick(Object.keys(METHODS.c)) };
    const config = randomConfig(m);
    const r = solveBLD(config);
    const alg = [config.scramble, format(r.cube.holdRotation, '2R'), format(r.allMoves, '2R')].join(' ');
    const pat = kp.defaultPattern().applyAlg(alg);
    // centres of one colour are identical pieces in cubing.js' default pattern
    const solved = pat.experimentalIsSolved({ ignorePuzzleOrientation: true, ignoreCenterOrientation: true });
    if (solved) out.ok++; else out.bad.push({ m, alg });
  }
  return out;
}
