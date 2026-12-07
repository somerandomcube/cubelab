// Memo tracing, the five BLD methods, parity handling and verification.
//
// Model: tracing works on a "virtual" cube. Each target t means "swap the buffer
// piece with the piece at t so the buffer sticker lands on t" (tau(b, t) in algbank).
// Doing those swaps in order solves the cube, so every method only has to realise
// products of them: OP/M2 one target at a time (plus a fixed side effect), Orozco one
// target at a time through a helper, Eka/3-Style two targets per commutator.
// Every step's algorithm is checked against the exact permutation it must perform,
// and the whole solution is replayed on the scrambled cube at the end.

import {
  FACES, applyMoves, permOf, compose, identity, invert, expand, parseMoves, isSolved, keyOf,
  invertPerm, samePerm, simplify, movedSlots,
} from './cube.js';
import {
  TYPE, PIECE, ORI, aligned, piecesOf, stickerName, pieceName, slotOf, makeLettering, ROTATIONS,
  faceColors, SPEFFZ_ORDER,
} from './pieces.js';
import {
  ALG, M2_CLASSIC, M2_ADVANCED, OROZCO_CORNERS, OROZCO_EDGES, PLL, MOVESET, tau, findAlg,
  tableDict, findSetup, findSetupNet, score, parityBridge,
} from './algbank.js';

const TYPE_NAME = { c: 'corners', e: 'edges' };
const tri = (b) => [b, b + "'", b + '2'];
const restrict = (p, type) => p.map((v, i) => (TYPE[i] === type ? v : i));
const S = slotOf;

// ------------------------------------------------------------------ methods meta

export const METHODS = {
  e: {
    op: { name: 'Old Pochmann', buffer: 'UR', helper: 'UL', helperLabel: 'Swap spot' },
    m2: { name: 'M2', buffer: 'DF', helper: 'UB', helperLabel: 'Target spot', fixed: true },
    orozco: { name: 'Orozco', buffer: 'UF', helper: 'UR', helperLabel: 'Helper' },
    eka: { name: 'Eka', buffer: 'UF', helper: 'UR', helperLabel: 'Helper' },
    '3style': { name: '3-Style', buffer: 'UF', helper: 'UR', helperLabel: 'Parity swap piece' },
  },
  c: {
    op: { name: 'Old Pochmann', buffer: 'UBL', helper: 'RDF', helperLabel: 'Swap spot' },
    orozco: { name: 'Orozco', buffer: 'UFR', helper: 'UBR', helperLabel: 'Helper' },
    eka: { name: 'Eka', buffer: 'UFR', helper: 'UBR', helperLabel: 'Helper' },
    '3style': { name: '3-Style', buffer: 'UFR', helper: 'UBR', helperLabel: 'Parity swap piece' },
  },
};

// ------------------------------------------------------------------ cube prep

export function prepareCube(scrambleText, scrOri, hold) {
  const scr = expand(scrambleText);
  const scrFrame = faceColors(scrOri.top, scrOri.front);
  if (!scrFrame) throw new Error('Scramble orientation: top and front colours must be adjacent.');
  const colorOf = (id) => scrFrame.colors[FACES[Math.floor(id / 9)]];
  const after = applyMoves(identity(), scr);
  let H = null, st = null;
  for (const rot of ROTATIONS) {
    const s2 = applyMoves(after, rot);
    if (colorOf(s2[4]) === hold.top && colorOf(s2[22]) === hold.front) { H = rot; st = s2; break; }
  }
  if (!H) throw new Error('Holding orientation: top and front colours must be adjacent (not the same or opposite).');
  let Q = null;
  for (const rot of ROTATIONS) {
    const s = applyMoves(identity(), rot);
    if (colorOf(s[4]) === hold.top && colorOf(s[22]) === hold.front) { Q = permOf(rot); break; }
  }
  const rel = st.map((id) => Q[id]);
  if (![4, 13, 22, 31, 40, 49].every((c) => rel[c] === c)) throw new Error('internal: centres misaligned');
  // colours of each face in the holding orientation (for drawing the net)
  const holdColors = {};
  for (const f of FACES) holdColors[f] = colorOf(st[FACES.indexOf(f) * 9 + 4]);
  return { rel, holdRotation: H, scramble: scr, holdColors };
}

// ------------------------------------------------------------------ tracing

export function trace(state, type, buffer, { relabel = null, breakOrder }) {
  const v = state.slice();
  if (relabel) for (let i = 0; i < 54; i++) if (TYPE[i] === type) v[i] = relabel[v[i]];
  const pieces = piecesOf(type);
  const bufPiece = PIECE[buffer];
  const solvedPc = (pc) => pc.every((s) => v[s] === s);
  const swap = (x) => {
    const bp = aligned(buffer), xp = aligned(x);
    for (let k = 0; k < bp.length; k++) { const t = v[bp[k]]; v[bp[k]] = v[xp[k]]; v[xp[k]] = t; }
  };
  const targets = [], breaks = [];
  for (let guard = 0; guard < 80; guard++) {
    const x = v[buffer];
    if (PIECE[x] !== bufPiece) { targets.push(x); swap(x); continue; }
    const next = breakOrder.find((s) => TYPE[s] === type && PIECE[s] !== bufPiece && !solvedPc(pieces[PIECE[s]]));
    if (next === undefined) break;
    breaks.push(targets.length);
    targets.push(next);
    swap(next);
  }
  if (!pieces.every(solvedPc)) throw new Error('internal: tracing did not finish');
  return { targets, breaks };
}

// relabel map exchanging the identities of the buffer piece and piece p (aligned)
function weakSwapMap(b, p) {
  const m = identity();
  const bp = aligned(b), pp = aligned(p);
  for (let k = 0; k < bp.length; k++) { m[bp[k]] = pp[k]; m[pp[k]] = bp[k]; }
  return m;
}

// pieces that sit in their own slot but are twisted / flipped (for notes)
function misoriented(state, type, buffer) {
  const out = [];
  for (const pc of piecesOf(type)) {
    if (pc.every((s) => state[s] === s)) continue;
    if (!pc.every((s) => pc.includes(state[s]))) continue;
    const isBuffer = pc.includes(buffer);
    if (type === 'e') out.push({ piece: pieceName(pc[0]), how: 'flipped', isBuffer });
    else {
      const where = pc.find((s) => state[s] === pc[0]); // where its U/D-colour sticker is now
      out.push({ piece: pieceName(pc[0]), how: `twisted (its top/bottom colour faces ${FACES[Math.floor(where / 9)]})`, isBuffer });
    }
  }
  return out;
}

const parityOf = (state, type) => {
  // permutation parity of the pieces of `type`
  const pcs = piecesOf(type);
  const pos = pcs.map((pc) => PIECE[state[pc[0]]]);
  let par = 0;
  const seen = new Array(pos.length).fill(false);
  for (let i = 0; i < pos.length; i++) {
    if (seen[i]) continue;
    let len = 0, j = i;
    while (!seen[j]) { seen[j] = true; j = pos[j]; len++; }
    par ^= (len - 1) & 1;
  }
  return par;
};

// ------------------------------------------------------------------ OP planning

const OP_SETUP_MOVES = {
  e: ['L', 'l', 'D', 'd'].flatMap(tri), // J Perm: L, Lw, D, Dw only
  c: ['R', 'F', 'D'].flatMap(tri), // J Perm: D, F, R only
};
const otherType = (t) => (t === 'c' ? 'e' : 'c');

// all PLL variants (with AUF) and their effects — for custom-buffer OP swaps
let pllVariants = null;
function pllList() {
  if (!pllVariants) {
    pllVariants = [];
    for (const [n, a] of Object.entries(PLL)) for (const auf of ['', 'U', 'U2', "U'"]) {
      const moves = expand(auf ? `${a} ${auf}` : a);
      pllVariants.push({ name: `${n} perm`, notation: auf ? `${a} ${auf}` : a, moves, perm: permOf(moves) });
    }
  }
  return pllVariants;
}

// Is p (restricted to `type`) an aligned swap of exactly two pieces?
function isPureSwap(p, type) {
  const moved = movedSlots(restrict(p, type));
  const pcs = new Set(moved.map((s) => PIECE[s]));
  if (pcs.size !== 2) return null;
  const [a] = moved;
  const t = tau(aligned(a)[0], p[a]);
  return samePerm(restrict(t, type), restrict(p, type)) ? [a, p[a]] : null;
}

let opSetupList = null;
function swapSetups() {
  if (!opSetupList) {
    const seqs = [[]];
    for (const m of MOVESET.FACE) { seqs.push([m]); for (const m2 of MOVESET.FACE) if (m2[0] !== m[0]) seqs.push([m, m2]); }
    opSetupList = seqs.map((moves) => { const perm = permOf(moves); return { moves, perm, inv: invertPerm(perm) }; });
  }
  return opSetupList;
}

// Shortest [setup: PLL] whose effect on `type` is exactly the swap b↔h and whose
// effect on the other piece type is a clean 2-swap (the OP side effect).
function searchSwapAlg(type, b, h) {
  const want = restrict(tau(b, h), type);
  const o = otherType(type);
  const slots = [];
  for (let i = 0; i < 54; i++) if (TYPE[i] === type) slots.push(i);
  let best = null;
  for (const s of swapSetups()) {
    for (const v of pllList()) {
      let ok = true;
      for (const i of slots) if (s.inv[v.perm[s.perm[i]]] !== want[i]) { ok = false; break; }
      if (!ok) continue;
      const p = s.perm.map((x) => s.inv[v.perm[x]]);
      if ([4, 13, 22, 31, 40, 49].some((c) => p[c] !== c)) continue;
      if (!isPureSwap(p, o)) continue;
      const moves = simplify([...s.moves, ...v.moves, ...invert(s.moves)]);
      const sc = score(moves) + 0.5 * s.moves.length;
      if (!best || sc < best.score) best = { setup: s.moves, pll: v, moves, score: sc };
    }
  }
  return best;
}

// Default helper / swap spot for a (possibly custom) buffer.
export function defaultHelper(type, method, b) {
  const meta = METHODS[type][method];
  if (method === 'op') {
    const std = permOf(expand(type === 'e' ? ALG.T : ALG.Y));
    if (std[b] !== b && TYPE[std[b]] === type) return std[b]; // standard alg aligns the swap
    // custom buffer: pick the swap spot whose swap algorithm is shortest
    let best = null;
    for (const pc of piecesOf(type)) {
      if (pc.includes(b)) continue;
      const h = pc[ORI[b]]; // same sticker role as the buffer's (U/D ↔ U/D) first
      for (const cand of [h, ...pc.filter((s) => s !== h)]) {
        const r = searchSwapAlg(type, b, cand);
        if (r && (!best || r.score < best.score)) best = { score: r.score, h: cand };
        if (r) break;
      }
    }
    return best ? best.h : null;
  }
  const def = S(meta.helper);
  const pc = PIECE[def] !== PIECE[b] ? piecesOf(type)[PIECE[def]] : piecesOf(type).find((p) => !p.includes(b));
  return pc[ORI[b]];
}

export function planOP(type, b, h) {
  const o = otherType(type);
  const std = type === 'e' ? { name: 'T perm', moves: expand(ALG.T) } : { name: 'modified Y perm', moves: expand(ALG.Y) };
  const stdPerm = permOf(std.moves);
  let swap;
  if (samePerm(restrict(stdPerm, type), restrict(tau(b, h), type))) {
    swap = { ...std, standard: true, notation: type === 'e' ? ALG.T : ALG.Y };
  } else {
    const r = searchSwapAlg(type, b, h);
    if (!r) throw new Error(`No Old Pochmann swap algorithm found for buffer ${stickerName(b)} ↔ ${stickerName(h)}.`);
    swap = {
      name: r.setup.length ? `${r.pll.name} (setup ${r.setup.join(' ')})` : r.pll.name, moves: r.moves, standard: false,
      notation: r.setup.length ? `[${r.setup.join(' ')}: ${r.pll.notation}]` : r.pll.notation,
    };
  }
  const swapPerm = permOf(swap.moves);
  const side = restrict(swapPerm, o); // side effect on the other piece type
  const sidePair = isPureSwap(swapPerm, o);
  if (!sidePair) throw new Error('internal: OP swap side effect is not a clean swap');
  const protect = [...aligned(b), ...aligned(sidePair[0]), ...aligned(sidePair[1])];
  const specials = [];
  if (type === 'e') {
    specials.push({ name: 'Ja perm', moves: expand(ALG.Ja), notation: ALG.Ja });
    specials.push({ name: 'Jb perm', moves: expand(ALG.Jb), notation: ALG.Jb });
  }
  for (const sp of specials) sp.perm = permOf(sp.moves);
  const moves = swap.standard ? OP_SETUP_MOVES[type] : [...MOVESET.FACE, ...MOVESET.WIDE, ...MOVESET.SLICE];
  return { type, b, h, swap, side, sidePair, protect, specials, setupMoves: moves };
}

function opStep(plan, x) {
  const want = compose(tau(plan.b, x), plan.side);
  const sp = plan.specials.find((s) => samePerm(s.perm, want));
  if (sp) return { setup: [], core: sp.moves, coreName: sp.name, coreNotation: sp.notation, alt: altOPSetup(plan, x) };
  const su = findSetup(x, [plan.h], plan.protect, plan.setupMoves, { prefer: plan.type === 'e' ? ['L', 'D', 'l', 'd'] : ['R', 'F', 'D'] });
  if (su) return { setup: su.moves, core: plan.swap.moves, coreName: plan.swap.name, coreNotation: plan.swap.notation };
  // custom buffers only: no clean setup — use any [setup: PLL] with exactly this effect
  const r = findAlg(want);
  if (r && samePerm(permOf(r.moves), want)) return { alg: r };
  const net = findSetupNet(x, [plan.h], plan.protect, [...MOVESET.FACE, ...MOVESET.SLICE], 4);
  if (net) return { setup: net.moves, core: plan.swap.moves, coreName: plan.swap.name, coreNotation: plan.swap.notation };
  throw new Error(`No Old Pochmann setup found for ${stickerName(x)}`);
}
function altOPSetup(plan, x) {
  const su = findSetup(x, [plan.h], plan.protect, plan.setupMoves, { prefer: ['L', 'D', 'l', 'd'] });
  return su ? su.moves : null;
}

// ------------------------------------------------------------------ helpers

const sigmaM2 = (() => compose(permOf(['M2']), tau(S('DF'), S('UB'))))(); // UF↔DB + M centres
const M_SLICE = new Set(['UF', 'FU', 'DB', 'BD'].map(S));

function stepFrom(type, targets, alg, extra = {}) {
  if (alg.alg) return { type, targets, moves: alg.alg.moves, ...alg, ...extra };
  const moves = alg.setup && alg.setup.length
    ? [...alg.setup, ...alg.core, ...invert(alg.setup)]
    : alg.core;
  return { type, targets, moves, ...alg, ...extra };
}

function checkStep(step, want) {
  const got = permOf(step.moves);
  if (!samePerm(got, want)) throw new Error(`internal: step ${step.targets.map(stickerName).join('-')} has the wrong effect`);
}

function findOrThrow(want, opts, what) {
  const r = findAlg(want, opts);
  if (!r) throw new Error(`No algorithm found for ${what}`);
  return r;
}

const tablesCache = {};
const tableFor = (name, table) => tablesCache[name] || (tablesCache[name] = tableDict(table, name));

// ------------------------------------------------------------------ one part (edges or corners)

/**
 * Plan one piece type on `state`.
 * cfg: { method, buffer (slot), helper (slot), anyOrientation, m2Set, breakOrder }
 */
export function planPart(type, state, cfg, opPlans) {
  const { method, buffer: b, helper: h } = cfg;
  const odd = parityOf(state, type) === 1;
  const out = { type, method, buffer: b, helper: h, odd, steps: [] };
  out.misoriented = misoriented(state, type, b);

  let relabel = null;
  if (odd && (method === 'eka' || method === '3style') && type === 'e') {
    relabel = weakSwapMap(b, h);
    out.weakSwap = h;
  }
  const tr = trace(state, type, b, { relabel, breakOrder: cfg.breakOrder });
  let targets = tr.targets.slice();
  if (odd && (method === 'eka' || method === '3style') && type === 'c') {
    // ending on that piece already: the two would cancel, so leave both out
    if (targets[targets.length - 1] === h) { targets.pop(); out.cancelled = h; }
    else { targets.push(h); out.appended = h; }
  }
  out.targets = targets;
  out.breaks = tr.breaks;

  if (method === 'op') {
    const plan = opPlans[type];
    out.plan = plan;
    targets.forEach((x, i) => {
      const alg = opStep(plan, x);
      const step = stepFrom(type, [x], alg, { index: i });
      checkStep(step, compose(tau(b, x), plan.side));
      out.steps.push(step);
    });
  } else if (method === 'm2') {
    const table = cfg.m2Set === 'classic' ? M2_CLASSIC : M2_ADVANCED;
    targets.forEach((x, i) => {
      const second = i % 2 === 1;
      const eff = second && M_SLICE.has(x) ? sigmaM2[x] : x;
      const alg = table[stickerName(eff)];
      const moves = expand(alg);
      const step = { type, targets: [x], moves, setup: [], core: moves, coreNotation: alg, index: i, m2Swap: eff !== x ? eff : null };
      // first-letter semantics for `eff`: swap DF↔eff, then the M2 side effect
      checkStep(step, compose(tau(b, eff), sigmaM2));
      out.steps.push(step);
    });
  } else if (method === 'orozco') {
    const pref = type === 'c' ? tableFor('orozcoC', OROZCO_CORNERS) : tableFor('orozcoE', OROZCO_EDGES);
    targets.forEach((x, i) => {
      const first = i % 2 === 0;
      const want = first ? compose(tau(b, x), tau(b, h)) : compose(tau(b, h), tau(b, x));
      const step = { type, targets: [x], index: i, first };
      if (keyOf(want) === '') { step.moves = []; step.skip = true; out.steps.push(step); return; }
      const r = findOrThrow(want, { preferred: pref }, stickerName(x));
      Object.assign(step, { moves: r.moves, alg: r });
      checkStep(step, want);
      out.steps.push(step);
    });
  } else if (method === 'eka') {
    const pref = type === 'c' ? tableFor('orozcoC', OROZCO_CORNERS) : tableFor('orozcoE', OROZCO_EDGES);
    const helperSlots = cfg.anyOrientation ? aligned(h) : [h];
    const moveset = [...MOVESET.FACE, ...MOVESET.SLICE, ...MOVESET.WIDE];
    for (let i = 0; i < targets.length; i += 2) {
      const [t1, t2] = [targets[i], targets[i + 1]];
      const want = compose(tau(b, t1), tau(b, t2));
      let su = findSetup(t1, helperSlots, aligned(b), moveset, { prefer: ['R', 'U', 'D', 'L', 'F', 'B'], maxDepth: 4 });
      if (!su) su = findSetupNet(t1, helperSlots, aligned(b), [...MOVESET.FACE, ...MOVESET.SLICE], 4);
      if (!su) throw new Error(`No Eka setup for ${stickerName(t1)}`);
      const Sp = permOf(su.moves);
      const t2p = Sp[t2];
      const core = findOrThrow(compose(tau(b, su.dest), tau(b, t2p)), { preferred: pref }, `${stickerName(b)}-${stickerName(su.dest)}-${stickerName(t2p)}`);
      const step = {
        type, targets: [t1, t2], index: i, setup: su.moves, coreAlg: core, helperSlot: su.dest, movedSecond: t2p,
        moves: [...su.moves, ...core.moves, ...invert(su.moves)],
      };
      checkStep(step, want);
      out.steps.push(step);
    }
  } else if (method === '3style') {
    for (let i = 0; i < targets.length; i += 2) {
      const [t1, t2] = [targets[i], targets[i + 1]];
      const want = compose(tau(b, t1), tau(b, t2));
      const step = { type, targets: [t1, t2], index: i };
      const r = findOrThrow(want, {}, `${stickerName(b)}-${stickerName(t1)}-${stickerName(t2)}`);
      Object.assign(step, { moves: r.moves, alg: r });
      checkStep(step, want);
      out.steps.push(step);
    }
  } else throw new Error('unknown method ' + method);

  out.moves = out.steps.flatMap((s) => s.moves);
  return out;
}

// ------------------------------------------------------------------ parity fixes

let parityPref = null;
function parityTable() {
  if (!parityPref) {
    parityPref = tableDict({
      'Jb perm': ALG.Jb, 'R perm (J Perm OP parity)': ALG.OPparity, 'T perm': ALG.T, 'Ja perm': ALG.Ja,
    }, 'parity');
  }
  return parityPref;
}

function fixResidual(state) {
  if (isSolved(state)) return null;
  const tryOne = (st) => {
    const r = findAlg(st.slice(), { preferred: parityTable() });
    return r && samePerm(permOf(r.moves), st) ? r : null;
  };
  const centresOff = [4, 13, 22, 31, 40, 49].some((c) => state[c] !== c);
  if (!centresOff) {
    const r = tryOne(state);
    if (r) return [{ alg: r }];
  }
  // M-slice still off (M2 with odd targets): restore it first with the M2 parity alg
  const out = [];
  let st = state;
  if (centresOff) {
    const m2 = expand(ALG.M2parity);
    st = applyMoves(state, m2);
    out.push({ named: 'M2 parity', moves: m2, notation: ALG.M2parity });
    if (isSolved(st)) return out;
    const r2 = tryOne(st);
    if (r2) return [...out, { alg: r2 }];
  }
  // unusual custom buffers: [setup: T perm] + one commutator per piece type
  const br = parityBridge(st);
  if (br) {
    out.push({ named: 'parity swap', moves: br.moves, setup: br.setup, notation: PLL.T });
    for (const type of ['e', 'c']) {
      const want = restrict(br.after, type);
      if (keyOf(want) === '') continue;
      const r = findAlg(want);
      if (!r || !samePerm(permOf(r.moves), want)) throw new Error('internal: parity bridge');
      out.push({ alg: r, after: type });
    }
    return out;
  }
  throw new Error('internal: could not find a parity algorithm');
}

// ------------------------------------------------------------------ full solve

export function solveBLD(config) {
  const cube = prepareCube(config.scramble, config.scrOri, config.hold);
  const letter = makeLettering(config.letters);
  const order = config.order === 'corners' ? ['c', 'e'] : ['e', 'c'];
  const breakOrderFor = (t) => {
    const custom = (config.breakPriority && config.breakPriority[t]) || '';
    const byLetter = new Map(SPEFFZ_ORDER[t].map((s) => [letter[s], s]));
    const pri = [...custom].map((ch) => byLetter.get(ch)).filter((s) => s !== undefined);
    return [...pri, ...SPEFFZ_ORDER[t].filter((s) => !pri.includes(s))];
  };
  const cfgFor = (t) => ({ ...config[t], breakOrder: breakOrderFor(t), m2Set: config.m2Set });

  const opPlans = {};
  for (const t of ['c', 'e']) if (config[t].method === 'op') opPlans[t] = planOP(t, config[t].buffer, config[t].helper);

  let state = cube.rel;
  const part1 = planPart(order[0], state, cfgFor(order[0]), opPlans);
  state = applyMoves(state, part1.moves);

  // between the two parts
  let between = null;
  const m1 = config[order[0]].method, m2 = config[order[1]].method;
  if (part1.odd && m1 === 'op' && m2 === 'op') {
    // undo part 1's side effect on part 2's pieces and pre-compensate part 2's side effect
    const want = compose(opPlans[order[0]].side, opPlans[order[1]].side);
    const parts = fixResidual(want);
    between = { kind: 'op-op', parts, moves: parts.flatMap((f) => (f.alg ? f.alg.moves : f.moves)) };
  } else if (part1.odd && m1 === 'm2') {
    const moves = expand(ALG.M2parity);
    between = { kind: 'm2', parts: [{ named: 'M2 parity', moves, notation: ALG.M2parity }], moves };
  }
  if (between) state = applyMoves(state, between.moves);

  const before2 = state;
  const part2 = planPart(order[1], state, cfgFor(order[1]), opPlans);
  state = applyMoves(state, part2.moves);

  // what part 2 traced vs. the scramble (memo swaps caused by part 1)
  const t2 = order[1];
  const changed = piecesOf(t2).filter((pc) => pc.some((s) => before2[s] !== cube.rel[s])).map((pc) => pieceName(pc[0]));
  part2.tracedAfter = changed;

  const endFix = fixResidual(state);
  let finalState = state;
  if (endFix) for (const f of endFix) finalState = applyMoves(finalState, f.alg ? f.alg.moves : f.moves);

  const all = [...part1.moves, ...(between ? between.moves : []), ...part2.moves,
    ...(endFix ? endFix.flatMap((f) => (f.alg ? f.alg.moves : f.moves)) : [])];
  const verified = isSolved(applyMoves(cube.rel, all)) && isSolved(finalState);

  return {
    cube, letter, order, parts: { [order[0]]: part1, [order[1]]: part2 }, first: part1, second: part2,
    between, endFix, allMoves: all, verified, config,
  };
}

export { TYPE_NAME, stickerName, pieceName, slotOf };
