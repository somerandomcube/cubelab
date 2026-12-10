// 4x4 BLD: memo tracing, methods, parity and verification.
//
// Same model as js/bld/methods.js: each target t means "swap the buffer piece with the piece
// at t" (tau). Every method realises products of those swaps, every step is checked against
// the exact permutation it must perform and the whole solution is replayed at the end.
//
// What is different on a 4x4:
//  · three piece types (x = x-centres, w = wings, c = corners);
//  · centres of one colour are interchangeable, so the centre trace chooses where to shoot;
//  · wing parity and corner parity are independent of each other, centres have none;
//  · there are no fixed centres, so the cube may be picked up in any of 24 orientations.

import {
  N, FACES, applyMoves, permOf, compose, identity, invert, expand, invertPerm, samePerm, simplify, movedSlots,
  keyOf, faceOf, faceIdx,
} from './cube.js';
import {
  TYPE, PIECE, ORI, aligned, piecesOf, stickerName, pieceName, slotOf, makeLettering, ROTATIONS, faceColors,
  speffzOrder, withHand, HAND,
} from './pieces.js';
import {
  ALG, R2_NOAH, R2_WIKI, R2_MINE, U2_CENTRES, U2_MINE, u2Table, OROZCO_CORNERS, FACE_PLL, MOVESET, ALL_MOVES, tau, findAlg, findParity, findFacePLL, tableDict,
  findSetup, findSetupNet, netSetupTable, score, sameUpToCentres, restrict, withoutCentres, setupList, styleNotation,
} from './algbank.js';

const S = slotOf;
const tri = (b) => [b, b + "'", b + '2'];
export const TYPES = ['x', 'w', 'c'];
export const TYPE_NAME = { x: 'centres', w: 'wings', c: 'corners' };

// ------------------------------------------------------------------ methods meta

export const METHODS = {
  x: {
    u2: { name: 'U2', buffer: 'Ubl', helper: 'Ufr', helperLabel: 'Target spot', buffers: ['Ubl', 'Ubr', 'Ufr', 'Ufl'] },
    orozco: { name: 'Orozco', buffer: 'Ubl', helper: 'Ubr', helperLabel: 'Helper' },
    eka: { name: 'Eka', buffer: 'Ubl', helper: 'Ubr', helperLabel: 'Helper' },
    '3style': { name: '3-Style', buffer: 'Ubl', helper: 'Ubr', helperLabel: 'Odd-letter partner' },
  },
  w: {
    op: { name: 'Old Pochmann', buffer: 'URb', helper: 'ULf', helperLabel: 'Swap spot', fixed: true },
    r2: { name: 'r2', buffer: 'DFr', helper: 'UBr', helperLabel: 'Target spot', fixed: true },
    orozco: { name: 'Orozco', buffer: 'UFr', helper: 'BUr', helperLabel: 'Helper' },
    eka: { name: 'Eka', buffer: 'UFr', helper: 'BUr', helperLabel: 'Helper' },
    '3style': { name: '3-Style', buffer: 'UFr', helper: 'BUr', helperLabel: 'Parity swap piece' },
  },
  c: {
    op: { name: 'Old Pochmann', buffer: 'UBL', helper: 'RDF', helperLabel: 'Swap spot' },
    orozco: { name: 'Orozco', buffer: 'UFR', helper: 'UBR', helperLabel: 'Helper' },
    eka: { name: 'Eka', buffer: 'UFR', helper: 'UBR', helperLabel: 'Helper' },
    '3style': { name: '3-Style', buffer: 'UFR', helper: 'UBR', helperLabel: 'Parity swap piece' },
  },
};

// r2 and U2: one turn swaps the buffer with the target spot and shifts some other pieces
// (`sigma`), which cancels in pairs. `special`: targets moved by sigma themselves.
const swapMethod = (type, move, b, h, special, tables) => ({
  type, move, b: S(b), h: S(h), sigma: compose(permOf([move]), tau(S(b), S(h))), special: new Set(special.map(S)), tables,
});
export const SWAP = {
  r2: swapMethod('w', '2R2', 'DFr', 'UBr', ['FUr', 'BDr'], { mine: R2_MINE, noah: R2_NOAH, wiki: R2_WIKI }),
  u2: swapMethod('x', 'U2', 'Ubr', 'Ufl', ['Ubl', 'Ufr'], { noah: U2_CENTRES }),
};
// U2 works from any of the four U centres; the target spot is always the one diagonally opposite
export const u2Opposite = (b) => permOf(['U2'])[b];
const u2Swaps = new Map([[S('Ubr'), SWAP.u2]]);
export function swapFor(method, b) {
  if (method !== 'u2') return SWAP[method];
  if (!u2Swaps.has(b)) {
    if (!METHODS.x.u2.buffers.includes(stickerName(b))) throw new Error('U2 needs a buffer on the U face.');
    const side = METHODS.x.u2.buffers.filter((n) => S(n) !== b && S(n) !== u2Opposite(b));
    const tables = { noah: u2Table(b) };
    if (stickerName(b) === U2_MINE.buffer) tables.mine = { ...tables.noah, ...U2_MINE.algs };
    u2Swaps.set(b, swapMethod('x', 'U2', stickerName(b), stickerName(u2Opposite(b)), side, tables));
  }
  return u2Swaps.get(b);
}

// ------------------------------------------------------------------ cube prep

export const ALL_ROTATIONS = ROTATIONS.map((r) => r.join(' '));

/**
 * Scramble, then pick the cube up. `rotation`: 'scr' (as scrambled, turned so your colours
 * face up/front), 'centres' / 'letters' (best of 24) or an explicit rotation like "x y'".
 */
export function prepareCube(scrambleText, scrOri, hold, rotation, countLetters) {
  const scr = expand(scrambleText, { lower: 'wide' });
  const scrFrame = faceColors(scrOri.top, scrOri.front);
  if (!scrFrame) throw new Error('Scramble orientation: top and front colours must be adjacent.');
  const colorOf = (id) => scrFrame.colors[faceOf(id)];
  const after = applyMoves(identity(), scr);
  let Q = null, H0 = null;
  for (const rot of ROTATIONS) {
    const s = applyMoves(identity(), rot);
    if (colorOf(s[0]) === hold.top && colorOf(s[32]) === hold.front) { Q = permOf(rot); H0 = rot; break; }
  }
  if (!Q) throw new Error('Holding orientation: top and front colours must be adjacent (not the same or opposite).');
  const relFor = (rot) => applyMoves(after, rot).map((id) => Q[id]);
  const solvedOf = (rel, t) => {
    let n = 0;
    for (let i = 0; i < N; i++) if (TYPE[i] === t && (t === 'x' ? faceIdx(rel[i]) === faceIdx(i) : rel[i] === i)) n++;
    return n;
  };
  let H = H0;
  if (rotation === 'centres' || rotation === 'letters') {
    let best = null;
    // the plain orientation first, so it wins ties
    for (const rot of [H0, ...ROTATIONS.filter((r) => r !== H0)]) {
      const rel = relFor(rot);
      const value = rotation === 'centres'
        ? solvedOf(rel, 'x') * 1000 + solvedOf(rel, 'w') * 5 + solvedOf(rel, 'c') * 3 - rot.length
        : -countLetters(rel) * 10 - rot.length;
      if (!best || value > best.value) best = { value, rot };
    }
    H = best.rot;
  } else if (rotation && rotation !== 'scr') {
    H = ROTATIONS.find((r) => r.join(' ') === rotation) || H0;
  } else if (rotation === '') H = [];
  const rel = relFor(H);
  return { rel, holdRotation: H, scramble: scr, holdColors: faceColors(hold.top, hold.front).colors };
}

// ------------------------------------------------------------------ tracing

// corners and wings
export function trace(state, type, buffer, breakOrder) {
  const v = state.slice();
  const pieces = piecesOf(type);
  const bufPiece = PIECE[buffer];
  const solvedPc = (pc) => pc.every((s) => v[s] === s);
  const swap = (x) => {
    const bp = aligned(buffer), xp = aligned(x);
    for (let k = 0; k < bp.length; k++) { const t = v[bp[k]]; v[bp[k]] = v[xp[k]]; v[xp[k]] = t; }
  };
  const targets = [], breaks = [];
  for (let guard = 0; guard < 120; guard++) {
    const x = v[buffer];
    if (PIECE[x] !== bufPiece) { targets.push(x); swap(x); continue; }
    const next = breakOrder.find((s) => PIECE[s] !== bufPiece && !solvedPc(pieces[PIECE[s]]));
    if (next === undefined) break;
    breaks.push(targets.length);
    targets.push(next);
    swap(next);
  }
  if (!pieces.every(solvedPc)) throw new Error('internal: tracing did not finish');
  return { targets, breaks };
}

// Centres: the piece in the buffer goes to *any* unsolved slot of its colour. With `smart`
// the first slot in letter order that does not cost an extra cycle break is chosen, else
// simply the first unsolved one. `choices` lists the letters where that made a difference.
export function traceCentres(state, buffer, breakOrder, smart = true) {
  const col = Array.from(state, faceIdx); // colour (as a face) sitting in each slot
  const home = faceIdx(buffer);
  const open = (s) => s !== buffer && col[s] !== faceIdx(s);
  // letters still needed: every unsolved slot, plus one per group of colours that can't be
  // reached from the piece in hand
  const cost = () => {
    const root = [0, 1, 2, 3, 4, 5];
    const find = (a) => { while (root[a] !== a) a = root[a]; return a; };
    let n = 0;
    for (const s of breakOrder) if (open(s)) { n++; root[find(faceIdx(s))] = find(col[s]); }
    root[find(home)] = find(col[buffer]);
    const groups = new Set();
    for (const s of breakOrder) if (open(s)) groups.add(find(faceIdx(s)));
    groups.delete(find(home));
    return n + groups.size;
  };
  const swap = (x) => { const t = col[buffer]; col[buffer] = col[x]; col[x] = t; };
  const choose = (cands) => {
    if (!smart || cands.length === 1) return cands[0];
    let best = null;
    for (const s of cands) {
      swap(s);
      const c = cost();
      swap(s);
      if (!best || c < best.c) best = { s, c };
    }
    if (best.s !== cands[0]) choices.push({ index: targets.length, instead: cands[0], holds: col[cands[0]], home: col[cands[0]] === home });
    return best.s;
  };
  const targets = [], breaks = [], choices = [];
  for (let guard = 0; guard < 120; guard++) {
    const c = col[buffer];
    let cands = breakOrder.filter((s) => faceIdx(s) === c && open(s));
    if (!cands.length) {
      cands = breakOrder.filter(open);
      if (!cands.length) break;
      breaks.push(targets.length);
    }
    const x = choose(cands);
    targets.push(x);
    swap(x);
  }
  for (let i = 0; i < N; i++) if (TYPE[i] === 'x' && col[i] !== faceIdx(i)) throw new Error('internal: centre tracing did not finish');
  return { targets, breaks, choices };
}

const traceType = (type, state, cfg) => (type === 'x'
  ? traceCentres(state, cfg.buffer, cfg.breakOrder, cfg.smart !== false)
  : trace(state, type, cfg.buffer, cfg.breakOrder));

// corners twisted in their own slot (for notes)
function twisted(state, buffer) {
  const out = [];
  for (const pc of piecesOf('c')) {
    if (pc.every((s) => state[s] === s) || !pc.every((s) => pc.includes(state[s]))) continue;
    const where = pc.find((s) => state[s] === pc[0]);
    out.push({ piece: pieceName(pc[0]), how: `twisted (its top/bottom colour faces ${faceOf(where)})`, isBuffer: pc.includes(buffer) });
  }
  return out;
}

// ------------------------------------------------------------------ Old Pochmann

// Does p swap exactly two edge pairs (dedges) — the side effect of a corner-swap PLL?
function dedgeSwap(p) {
  const moved = movedSlots(restrict(p, 'w'));
  const pcs = [...new Set(moved.map((s) => PIECE[s]))];
  if (pcs.length !== 4) return null;
  return moved.every((s) => p[p[s]] === s) ? pcs : null;
}

let pllVariants = null;
function pllList() {
  if (!pllVariants) {
    pllVariants = [];
    for (const [n, a] of FACE_PLL) for (const auf of ['', 'U', 'U2', "U'"]) {
      const notation = auf ? `${a} ${auf}` : a;
      const moves = expand(notation);
      pllVariants.push({ name: `${n} perm`, notation, moves, perm: permOf(moves) });
    }
  }
  return pllVariants;
}

// Shortest [setup: PLL] that swaps corners b↔h and, besides, two edge pairs.
function searchCornerSwap(b, h) {
  const want = tau(b, h);
  const slots = [];
  for (let i = 0; i < N; i++) if (TYPE[i] === 'c') slots.push(i);
  let best = null;
  for (const s of setupList(MOVESET.FACE, 2)) {
    const inv = invertPerm(s.perm);
    for (const v of pllList()) {
      if (!slots.every((i) => inv[v.perm[s.perm[i]]] === want[i])) continue;
      const p = s.perm.map((x) => inv[v.perm[x]]);
      if (!dedgeSwap(p)) continue;
      const moves = simplify([...s.moves, ...v.moves, ...invert(s.moves)]);
      const sc = score(moves) + 0.5 * s.moves.length;
      if (!best || sc < best.score) best = { setup: s.moves, pll: v, moves, score: sc };
    }
  }
  return best;
}

const opCache = new Map();
export function planOP(type, b, h) {
  const ck = `${type}:${b}:${h}`;
  if (opCache.has(ck)) return opCache.get(ck);
  let plan;
  if (type === 'w') {
    // T perm: URb↔ULf, side effect URf↔ULb, UFR↔UBR (and a turn of the U centres)
    const moves = expand(ALG.T);
    const perm = permOf(moves);
    if (perm[b] !== h || perm[h] !== b) {
      throw new Error('Old Pochmann wings need buffer URb and swap spot ULf.');
    }
    const side = withoutCentres(compose(tau(b, h), perm));
    const fixed = [...aligned(b), ...movedSlots(side)];
    const uCentres = [...Array(N).keys()].filter((i) => TYPE[i] === 'x' && faceOf(i) === 'U');
    const wanted = piecesOf('w').map((pc) => pc[ORI[b]]).filter((s) => PIECE[s] !== PIECE[b]);
    const setups = netSetupTable(h, fixed, uCentres, wanted);
    plan = { type, b, h, swap: { name: 'T perm', moves, notation: ALG.T, standard: true }, side, setups };
  } else {
    const std = expand(ALG.Y);
    const stdPerm = permOf(std);
    let swap;
    if (samePerm(restrict(stdPerm, 'c'), tau(b, h))) swap = { name: 'modified Y perm', moves: std, standard: true, notation: ALG.Y };
    else {
      const r = searchCornerSwap(b, h);
      if (!r) throw new Error(`No Old Pochmann swap algorithm found for buffer ${stickerName(b)} ↔ ${stickerName(h)}.`);
      swap = {
        name: r.setup.length ? `${r.pll.name} (setup ${r.setup.join(' ')})` : r.pll.name, moves: r.moves, standard: false,
        notation: r.setup.length ? `[${r.setup.join(' ')}: ${r.pll.notation}]` : r.pll.notation,
      };
    }
    const perm = permOf(swap.moves);
    const side = restrict(perm, 'w');
    const pieces = dedgeSwap(perm);
    plan = {
      type, b, h, swap, side,
      sidePairs: [...new Set(pieces.map((p) => pieceName(piecesOf('w')[p][0]).slice(0, 2)))],
      protect: [...aligned(b), ...movedSlots(side)],
      setupMoves: swap.standard ? ['R', 'F', 'D'].flatMap(tri) : MOVESET.FACE,
    };
  }
  opCache.set(ck, plan);
  return plan;
}

function opStep(plan, x) {
  const core = { core: plan.swap.moves, coreName: plan.swap.name, coreNotation: plan.swap.notation };
  if (plan.type === 'w') {
    if (x === plan.h) return { setup: [], ...core };
    const su = plan.setups.get(x);
    if (su) return { setup: su.moves, ...core };
    // URf / ULb are swapped by the T perm itself: a 3-cycle first, then the T perm
    const pre = findOrThrow(compose(tau(plan.b, x), tau(plan.b, plan.h)), {}, stickerName(x));
    return { setup: [], ...core, pre, core: [...pre.moves, ...core.core] };
  }
  const su = findSetup(x, [plan.h], plan.protect, plan.setupMoves, { prefer: ['R', 'F', 'D'] })
    || findSetupNet(x, [plan.h], plan.protect, MOVESET.FACE, 4);
  if (su) return { setup: su.moves, ...core };
  // custom buffers only: no clean setup → a PLL with exactly this effect, else 3-cycle + swap
  const pll = findFacePLL(compose(tau(plan.b, x), plan.side));
  if (pll) return { alg: pll };
  const pre = findOrThrow(compose(tau(plan.b, x), tau(plan.b, plan.h)), {}, stickerName(x));
  return { setup: [], ...core, pre, core: [...pre.moves, ...core.core] };
}

// Default helper / swap spot for a (possibly custom) buffer.
export function defaultHelper(type, method, b) {
  const meta = METHODS[type][method];
  if (meta.fixed) return withHand(S(meta.helper), HAND[b] || 'right');
  if (method === 'u2') return u2Opposite(b);
  if (method === 'op') { // corners
    const std = permOf(expand(ALG.Y));
    if (std[b] !== b) return std[b];
    let best = null;
    for (const pc of piecesOf('c')) {
      if (pc.includes(b)) continue;
      for (const cand of [pc[ORI[b]], ...pc.filter((s) => s !== pc[ORI[b]])]) {
        const r = searchCornerSwap(b, cand);
        if (r && (!best || r.score < best.score)) best = { score: r.score, h: cand };
        if (r) break;
      }
    }
    return best ? best.h : null;
  }
  if (type === 'x') return helperChoices('x', method, b)[0];
  const def = S(meta.helper);
  const pc = PIECE[def] !== PIECE[b] ? piecesOf(type)[PIECE[def]] : piecesOf(type).find((p) => !p.includes(b));
  return pc[ORI[b]];
}

// Centre helpers sit on the buffer's own face: those pieces share a colour, so an odd
// number of letters never leaves anything visible behind.
export function helperChoices(type, method, b, hand = HAND[b] || 'right') {
  const slots = speffzOrder(type, hand).filter((s) => PIECE[s] !== PIECE[b]);
  if (type !== 'x') return slots;
  const meta = METHODS.x[method];
  if (method === 'u2') return meta.buffers.map(S); // picking a target spot moves the buffer along
  const same = slots.filter((s) => faceIdx(s) === faceIdx(b));
  const def = S(meta.helper);
  return same.includes(def) ? [def, ...same.filter((s) => s !== def)] : same;
}

// ------------------------------------------------------------------ one part

function stepFrom(type, targets, alg, extra = {}) {
  if (alg.alg) return { type, targets, moves: alg.alg.moves, ...alg, ...extra };
  const moves = alg.setup && alg.setup.length ? [...alg.setup, ...alg.core, ...invert(alg.setup)] : alg.core;
  return { type, targets, moves, ...alg, ...extra };
}

function checkStep(step, want, loose = false) {
  const got = permOf(step.moves);
  if (!(loose ? sameUpToCentres(got, want) : samePerm(got, want))) {
    throw new Error(`internal: step ${step.targets.map(stickerName).join('-')} has the wrong effect`);
  }
}

function findOrThrow(want, opts, what) {
  const r = findAlg(want, opts);
  if (!r) throw new Error(`No algorithm found for ${what}`);
  return r;
}

let orozcoC = null;
const preferredFor = (type) => {
  if (type !== 'c') return null;
  if (!orozcoC) orozcoC = tableDict(OROZCO_CORNERS, 'orozcoC');
  return orozcoC;
};

/**
 * Plan one piece type on `state`.
 * cfg: { method, buffer, helper, anyOrientation, set, breakOrder, smart }
 */
export function planPart(type, state, cfg) {
  const { method, buffer: b, helper: h } = cfg;
  const out = { type, method, buffer: b, helper: h, steps: [], misoriented: type === 'c' ? twisted(state, b) : [] };
  const tr = traceType(type, state, cfg);
  const targets = tr.targets.slice();
  out.odd = targets.length % 2 === 1;
  out.letters = targets.length;
  if (out.odd && (method === 'eka' || method === '3style')) {
    // ending on that piece already: the two would cancel, so leave both out
    if (targets[targets.length - 1] === h) { targets.pop(); out.cancelled = h; }
    else { targets.push(h); out.appended = h; }
  }
  out.targets = targets;
  out.breaks = tr.breaks;
  out.choices = tr.choices || [];
  const name3 = (t1, t2) => `${stickerName(b)}-${stickerName(t1)}-${stickerName(t2)}`;

  if (method === 'op') {
    const plan = planOP(type, b, h);
    out.plan = plan;
    targets.forEach((x, i) => {
      // wings swapped by the T perm's own side effect trade places on every second letter
      const eff = type === 'w' && i % 2 === 1 ? plan.side[x] : x;
      const step = stepFrom(type, [x], opStep(plan, eff), { index: i, swapTo: eff !== x ? eff : null });
      checkStep(step, compose(tau(b, eff), plan.side), true);
      out.steps.push(step);
    });
  } else if (SWAP[method]) {
    const sw = swapFor(method, b);
    const table = sw.tables[cfg.set] || sw.tables.noah;
    targets.forEach((x, i) => {
      const canon = withHand(x, 'right');
      const eff = i % 2 === 1 && sw.special.has(canon) ? sw.sigma[canon] : canon;
      const alg = table[stickerName(eff)];
      const moves = expand(alg);
      const step = {
        type, targets: [x], moves, setup: [], core: moves, coreNotation: alg, index: i,
        swapTo: eff !== canon ? withHand(eff, HAND[x] || 'right') : null,
      };
      checkStep(step, compose(tau(sw.b, eff), sw.sigma));
      out.steps.push(step);
    });
  } else if (method === 'orozco') {
    const preferred = preferredFor(type);
    targets.forEach((x, i) => {
      const first = i % 2 === 0;
      const want = first ? compose(tau(b, x), tau(b, h)) : compose(tau(b, h), tau(b, x));
      const step = { type, targets: [x], index: i, first };
      if (keyOf(want) === '') { step.moves = []; step.skip = true; out.steps.push(step); return; }
      const r = findOrThrow(want, { preferred }, stickerName(x));
      Object.assign(step, { moves: r.moves, alg: r });
      checkStep(step, want);
      out.steps.push(step);
    });
  } else if (method === 'eka') {
    const preferred = preferredFor(type);
    const helperSlots = cfg.anyOrientation ? aligned(h) : [h];
    const moveset = type === 'c' ? MOVESET.FACE : ALL_MOVES;
    for (let i = 0; i < targets.length; i += 2) {
      const [t1, t2] = [targets[i], targets[i + 1]];
      const want = compose(tau(b, t1), tau(b, t2));
      const su = findSetup(t1, helperSlots, aligned(b), moveset, { prefer: ['R', 'U', 'D', 'L', 'F', 'B'], maxDepth: 4 })
        || findSetupNet(t1, helperSlots, aligned(b), MOVESET.FACE, 4);
      if (!su) throw new Error(`No Eka setup for ${stickerName(t1)}`);
      const t2p = permOf(su.moves)[t2];
      const core = findOrThrow(compose(tau(b, su.dest), tau(b, t2p)), { preferred }, name3(su.dest, t2p));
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
      const r = findOrThrow(want, {}, name3(t1, t2));
      Object.assign(step, { moves: r.moves, alg: r });
      checkStep(step, want);
      out.steps.push(step);
    }
  } else throw new Error('unknown method ' + method);

  out.moves = out.steps.flatMap((s) => s.moves);
  return out;
}

// ------------------------------------------------------------------ full solve

// every piece home, centres on the right faces
export const isSolved = (s) => sameUpToCentres(s, identity());
const centresSolved = (s) => { for (let i = 0; i < N; i++) if (TYPE[i] === 'x' && faceIdx(s[i]) !== faceIdx(i)) return false; return true; };

export function breakOrderFor(type, letter, hand, custom = '') {
  const order = speffzOrder(type, hand);
  const byLetter = new Map(order.map((s) => [letter[s], s]));
  const pri = [...custom].map((ch) => byLetter.get(ch)).filter((s) => s !== undefined);
  return [...pri, ...order.filter((s) => !pri.includes(s))];
}

/**
 * config: { scramble, scrOri, hold, rotation, order: ['x','w','c'], hand, letters{x,w,c},
 *           breakPriority{}, smart, x|w|c: { method, buffer, helper, anyOrientation, set } }
 */
export function solveBLD(config) {
  const hand = config.hand || 'right';
  const letter = makeLettering(config.letters, hand);
  const cfg = {};
  for (const t of TYPES) {
    const c = config[t];
    cfg[t] = {
      ...c, buffer: withHand(c.buffer, hand), helper: withHand(c.helper, hand), smart: config.smart,
      breakOrder: breakOrderFor(t, letter, hand, (config.breakPriority && config.breakPriority[t]) || ''),
    };
  }
  const countLetters = (rel) => TYPES.reduce((n, t) => n + traceType(t, rel, cfg[t]).targets.length, 0);
  const cube = prepareCube(config.scramble, config.scrOri, config.hold, config.rotation, countLetters);

  const order = config.order || TYPES;
  let state = cube.rel;
  const seq = []; // { kind: 'part' | 'fix', ... } in execution order
  const parts = {};
  const pending = []; // parity swaps that must wait until the centres are solved
  const apply = (moves) => { state = applyMoves(state, moves); };

  const flush = () => {
    while (pending.length && centresSolved(state)) {
      const { want, type } = pending.pop();
      const alg = findParity(want);
      if (!alg) throw new Error('internal: could not find a parity algorithm');
      seq.push({ kind: 'fix', type, alg, moves: alg.moves });
      apply(alg.moves);
    }
  };

  order.forEach((type, idx) => {
    const c = cfg[type];
    const changed = piecesOf(type).filter((pc) => pc.some((s) => (type === 'x'
      ? faceIdx(state[s]) !== faceIdx(cube.rel[s]) : state[s] !== cube.rel[s]))).map((pc) => pieceName(pc[0]));
    const part = planPart(type, state, c);
    part.tracedAfter = changed;
    parts[type] = part;
    seq.push({ kind: 'part', part });
    apply(part.moves);
    part.parity = part.odd;

    if (part.odd) {
      if (SWAP[c.method]) { // one more r2 / U2 cancels the side effect
        const m = [SWAP[c.method].move];
        seq.push({ kind: 'fix', type, named: c.method === 'r2' ? 'r2 parity' : 'U2 parity', moves: m, notation: c.method });
        apply(m);
        if (c.method === 'r2') pending.push({ type, want: tau(SWAP.r2.b, SWAP.r2.h) });
      } else if (c.method === 'op' && type === 'w') {
        const m = part.plan.swap.moves;
        seq.push({ kind: 'fix', type, named: 'T perm', moves: m, notation: part.plan.swap.notation });
        apply(m);
        pending.push({ type, want: tau(c.buffer, c.helper) });
      } else if (c.method === 'op') {
        // Y perms left two edge pairs swapped: wings still to come are traced that way
        if (order.slice(idx + 1).includes('w')) part.absorbed = true;
        else pending.push({ type, want: part.plan.side });
      } else if (type !== 'x') {
        pending.push({ type, want: tau(c.buffer, c.helper) });
      }
    }
    if (part.parity && type === 'x') part.parity = false; // same colour: nothing left to fix
    flush();
  });
  flush();

  const allMoves = seq.flatMap((s) => (s.kind === 'part' ? s.part.moves : s.moves));
  const verified = isSolved(applyMoves(cube.rel, allMoves)) && isSolved(state) && !pending.length;
  return { cube, letter, hand, order, parts, seq, allMoves, verified, config: { ...config, ...cfg } };
}

export { stickerName, pieceName, slotOf, styleNotation };
