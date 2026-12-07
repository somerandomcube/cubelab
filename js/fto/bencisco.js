// Bencisco-method FTO solver (Ben Streeter's method, per the official method
// document; stage piece sets from cubing.js's "Bencisco" FTO stickerings).
//
//   FC   first center: U's 3 center triangles + U's 3 edges          intuitive
//   F2T  first two triples: 2 corners + their 4 triangles             intuitive
//   SC   second center: F's 3 triangles + F's 3 edges                 intuitive
//   L2C  last two centers: BR + BL centers + the remaining 6 edges    intuitive
//   LBT  last bottom triple: the U/F corner + its 2 triangles         intuitive
//   L3T  last three triples, using only the method's four algorithms:
//          sledge R' L R L'   hedge R B' R' B   (sideways: F' U F U', U F' U' F)
//          TCP    F' U F' D' F U' F' D F'   and   F D' F U F' D F U' F
//        plus last-layer turns and T / Uv rotations, like a human solver.
//
// Intuitive stages: IDA* whose heuristic is the max of exact subset pattern
// databases (h == 0 ⟺ stage goal reached). Coordinates are small (corner
// state, colour-triple positions per center orbit, positions of tracked edge
// triples), so every table builds in well under a second — no caching.
// L3T: a table, built once, holding the cheapest combination of the four
// algorithms for every last-three-triples state; realized with as few
// rotations as possible.

import * as C from './core.js';

const STAGE_NAMES = ['FC', 'F2T', 'SC', 'L2C', 'LBT', 'L3T'];
const ALL_MOVES = Array.from({ length: 16 }, (_, i) => i);
const FACE = Object.fromEntries(C.FACE_NAMES.map((n, i) => [n, i]));

class TimeUp extends Error {}
const STAGE_ABORT = new Error('stage node cap');

// --------------------------------------------------------------- coordinates
const TRIPLES = [];
const TRIPLE_MASK = [];
const TRIPLE_RANK = new Int16Array(1 << 12).fill(-1);
for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) {
  const mask = (1 << a) | (1 << b) | (1 << c);
  TRIPLE_RANK[mask] = TRIPLES.length;
  TRIPLES.push([a, b, c]);
  TRIPLE_MASK.push(mask);
}
const N_T = 220;
const N_T2 = N_T * N_T;

// which 3 of a center orbit's 12 slots hold a given colour
function tripleMT(dstTable) {
  const mt = new Int16Array(N_T * 16);
  for (let r = 0; r < N_T; r++) {
    const [a, b, c] = TRIPLES[r];
    for (let m = 0; m < 16; m++) {
      const d = dstTable[m];
      mt[r * 16 + m] = TRIPLE_RANK[(1 << d[a]) | (1 << d[b]) | (1 << d[c])];
    }
  }
  return mt;
}

// positions of 3 labelled edge pieces: 12·11·10
const N_E3 = 1320;
const rankE3 = (p0, p1, p2) =>
  (p0 * 11 + p1 - (p1 > p0 ? 1 : 0)) * 10 + p2 - (p2 > p0 ? 1 : 0) - (p2 > p1 ? 1 : 0);
function e3MT() {
  const mt = new Int16Array(N_E3 * 16);
  for (let p0 = 0; p0 < 12; p0++) for (let p1 = 0; p1 < 12; p1++) for (let p2 = 0; p2 < 12; p2++) {
    if (p0 === p1 || p0 === p2 || p1 === p2) continue;
    const r = rankE3(p0, p1, p2);
    for (let m = 0; m < 16; m++) {
      const d = C.moveEdgeDst[m];
      mt[r * 16 + m] = rankE3(d[p0], d[p1], d[p2]);
    }
  }
  return mt;
}

// corner coordinate: the 24 corner-facelet colours, BFS-enumerated (11520)
function cornerTables() {
  const cf = C.cornerFaceletIdx;
  const slotOf = new Int8Array(72).fill(-1);
  cf.forEach((fi, k) => { slotOf[fi] = k; });
  const cDst = [];
  for (let m = 0; m < 16; m++) {
    const d = new Uint8Array(24);
    cf.forEach((fi, k) => { d[k] = slotOf[C.movePerm[m][fi]]; });
    cDst.push(d);
  }
  const solved = new Uint8Array(24);
  for (let k = 0; k < 24; k++) solved[k] = C.SOLVED_STATE[cf[k]];
  const key = (v) => String.fromCharCode(...v);
  const idOf = new Map([[key(solved), 0]]);
  const vecs = [solved];
  const mtRows = [];
  for (let qi = 0; qi < vecs.length; qi++) {
    const v = vecs[qi];
    const row = new Int32Array(16);
    for (let m = 0; m < 16; m++) {
      const d = cDst[m], v2 = new Uint8Array(24);
      for (let k = 0; k < 24; k++) v2[d[k]] = v[k];
      const k2 = key(v2);
      let id = idOf.get(k2);
      if (id === undefined) { id = vecs.length; idOf.set(k2, id); vecs.push(v2); }
      row[m] = id;
    }
    mtRows.push(row);
  }
  const mt = new Int32Array(vecs.length * 16);
  mtRows.forEach((row, i) => mt.set(row, i * 16));
  return { n: vecs.length, mt, idOf, vecs, slotOf };
}

// ------------------------------------------------------------- BFS for PDBs
function bfs1(n, mt, seeds) {
  const dist = new Uint8Array(n).fill(255);
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (const s of seeds) if (dist[s] === 255) { dist[s] = 0; queue[tail++] = s; }
  while (head < tail) {
    const r = queue[head++], d = dist[r] + 1, base = r * 16;
    for (let m = 0; m < 16; m++) {
      const r2 = mt[base + m];
      if (dist[r2] === 255) { dist[r2] = d; queue[tail++] = r2; }
    }
  }
  return dist;
}

function bfsPair(n1, mt1, n2, mt2, seeds, reachable) {
  const dist = new Uint8Array(n1 * n2).fill(255);
  const queue = new Int32Array(reachable);
  let head = 0, tail = 0;
  for (const s of seeds) if (dist[s] === 255) { dist[s] = 0; queue[tail++] = s; }
  while (head < tail) {
    const r = queue[head++], d = dist[r] + 1;
    const i1 = (r / n2) | 0, b1 = i1 * 16, b2 = (r - i1 * n2) * 16;
    for (let m = 0; m < 16; m++) {
      const r2 = mt1[b1 + m] * n2 + mt2[b2 + m];
      if (dist[r2] === 255) { dist[r2] = d; queue[tail++] = r2; }
    }
  }
  return dist;
}

// three disjoint colour triples of one center orbit (369600 reachable states)
function bfsTriple(mt, seeds) {
  const dist = new Uint8Array(N_T2 * N_T).fill(255);
  const queue = new Int32Array(369600);
  let head = 0, tail = 0;
  for (const s of seeds) if (dist[s] === 255) { dist[s] = 0; queue[tail++] = s; }
  while (head < tail) {
    const r = queue[head++], d = dist[r] + 1;
    const a = (r / N_T2) | 0, rem = r - a * N_T2, b = (rem / N_T) | 0, c = rem - b * N_T;
    const ab = a * 16, bb = b * 16, cb = c * 16;
    for (let m = 0; m < 16; m++) {
      const r2 = (mt[ab + m] * N_T + mt[bb + m]) * N_T + mt[cb + m];
      if (dist[r2] === 255) { dist[r2] = d; queue[tail++] = r2; }
    }
  }
  return dist;
}

function cornerSubsetPDB(corner, pieces) {
  const checks = pieces.map((ids) => ids.map((fi) => [corner.slotOf[fi], C.SOLVED_STATE[fi]]));
  const seeds = [];
  for (let s = 0; s < corner.n; s++) {
    const v = corner.vecs[s];
    if (checks.every((piece) => piece.every(([slot, col]) => v[slot] === col))) seeds.push(s);
  }
  return bfs1(corner.n, corner.mt, seeds);
}

// -------------------------------------------------------- stage piece sets
function buildStageDefs() {
  const facesOf = (ids) => new Set(ids.map((i) => C.facelets[i].face));
  const isFaces = (s, names) => s.size === names.length && names.every((x) => s.has(FACE[x]));
  const edgeByFaces = (a, b) => {
    for (let e = 0; e < 12; e++) if (isFaces(facesOf(C.edgePositions[e]), [a, b])) return e;
    throw new Error(`no edge ${a}-${b}`);
  };
  const byVertex = new Map();
  for (let i = 0; i < 72; i++) {
    const f = C.facelets[i];
    if (f.type !== 'c') continue;
    const c = f.centroid, ax = c.map(Math.abs);
    const k = ax.indexOf(Math.max(...ax));
    const key = `${k},${Math.sign(c[k])}`;
    if (!byVertex.has(key)) byVertex.set(key, []);
    byVertex.get(key).push(i);
  }
  const cornerByFaces = (names) => {
    for (const ids of byVertex.values()) if (isFaces(facesOf(ids), names)) return ids;
    throw new Error(`no corner ${names}`);
  };
  // a center slot on face X lies in the layers of exactly two other faces
  const layersOf = (fi, face) => {
    const out = [];
    for (let m = 0; m < 8; m++) if (m !== face && C.moveMoving[m * 2].includes(fi)) out.push(m);
    return out;
  };
  const bSlot = (face, strips) => {
    for (let k = 0; k < 12; k++) {
      const fi = C.centerBIdx[k];
      if (C.facelets[fi].face !== FACE[face]) continue;
      const l = layersOf(fi, FACE[face]);
      if (l.length === 2 && strips.every((s) => l.includes(FACE[s]))) return k;
    }
    throw new Error(`no ${face} center slot with strips ${strips}`);
  };
  const eFC = [edgeByFaces('U', 'R'), edgeByFaces('U', 'L'), edgeByFaces('U', 'B')];
  const eSC = [edgeByFaces('F', 'R'), edgeByFaces('F', 'L'), edgeByFaces('F', 'D')];
  const eL2C = [];
  for (let e = 0; e < 12; e++) if (!eFC.includes(e) && !eSC.includes(e)) eL2C.push(e);
  const aHome = C.CLASS_A_FACES.map((f) => {
    let mask = 0;
    for (let k = 0; k < 12; k++) if (C.facelets[C.centerAIdx[k]].face === f) mask |= 1 << k;
    return TRIPLE_RANK[mask];
  });
  const b = {
    R1: bSlot('R', ['U', 'BR']), L1: bSlot('L', ['U', 'BL']),
    B1: bSlot('B', ['U', 'BL']), B2: bSlot('B', ['U', 'BR']),
    R2: bSlot('R', ['U', 'F']), L2: bSlot('L', ['U', 'F']),
  };
  const lbtB = Object.values(b);
  const bottomSlots = [];
  for (let k = 0; k < 12; k++) {
    if (lbtB.includes(k) || C.facelets[C.centerBIdx[k]].face === FACE.D) continue;
    bottomSlots.push(k);
  }
  return {
    eFC, eSC, eL2C, aHome, b, bottomSlots,
    cornersF2T: [cornerByFaces(['U', 'R', 'B', 'BR']), cornerByFaces(['U', 'L', 'B', 'BL'])],
    cornersLBT: [cornerByFaces(['U', 'R', 'B', 'BR']), cornerByFaces(['U', 'L', 'B', 'BL']), cornerByFaces(['U', 'F', 'R', 'L'])],
  };
}

// heuristic components and per-stage sets
const H_C2 = 1, H_C3 = 2, H_A1 = 4, H_A2 = 8, H_A3 = 16, H_BF = 32, H_BL = 64;
const H_E1 = 128, H_E2 = 256, H_E6 = 512;
const STAGE_FLAGS = [
  H_A1 | H_E1,                                   // FC
  H_C2 | H_A1 | H_BF | H_E1,                     // F2T
  H_C2 | H_A2 | H_BF | H_E1 | H_E2,              // SC
  H_C2 | H_A3 | H_BF | H_E1 | H_E2 | H_E6,       // L2C
  H_C3 | H_A3 | H_BL | H_E1 | H_E2 | H_E6,       // LBT
];

// ------------------------------------------------- the method's algorithms
const L3T_MACROS = [
  { notation: 'U' }, { notation: "U'" }, { notation: 'R' }, { notation: "R'" },
  { notation: "R' L R L'", alg: 'sledge' },
  { notation: "R B' R' B", alg: 'hedge' },
  { notation: "F' U F U'", alg: 'sledge', sideways: true },
  { notation: "U F' U' F", alg: 'hedge', sideways: true },
  { notation: "F' U F' D' F U' F' D F'", alg: 'TCP' },
  { notation: "F D' F U F' D F U' F", alg: "TCP'" },
].map((m) => ({ ...m, moves: C.parseMoves(m.notation) }));
// rotations a solver uses to re-grip; BFS picks the fewest between grips
const ROT_TOKENS = C.parseMoves("Uv Uv' T T' Fv Fv' Rv Rv' Lv Lv'");

const permKey = (p) => String.fromCharCode(...p);

function rotationTokens(rot) {
  if (C.permIsIdentity(rot)) return [];
  const eq = (a, b) => { for (let i = 0; i < 72; i++) if (a[i] !== b[i]) return false; return true; };
  for (let m = 16; m < 32; m++) if (eq(C.movePerm[m], rot)) return [m];
  for (let m1 = 16; m1 < 32; m1++) {
    for (let m2 = 16; m2 < 32; m2++) if (eq(C.compose(C.movePerm[m1], C.movePerm[m2]), rot)) return [m1, m2];
  }
  throw new Error('rotation not expressible in ≤2 Xv tokens');
}

// notation with consecutive equal rotations folded (T T → T2)
function formatTokens(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    if ((ids[i] === C.T_MOVE || ids[i] === C.T_MOVE + 1) && ids[i + 1] === ids[i]) { out.push('T2'); i++; continue; }
    out.push(C.MOVE_NAMES[ids[i]]);
  }
  return out.join(' ');
}

// ---------------------------------------------------------------------------
export class BenciscoSolver {
  constructor() {
    const t0 = performance.now();
    this.defs = buildStageDefs();
    this.corner = cornerTables();
    this.aMT = tripleMT(C.moveCenterADst);
    this.bMT = tripleMT(C.moveCenterBDst);
    this.eMT = e3MT();
    this._buildPDBs();
    this._buildOrientations();
    this._buildL3T();
    this.rotTokens = C.rotationPerm.map(rotationTokens);
    this.path = new Int8Array(64);
    this.nodes = 0;
    this.deadline = 0;
    this.stageLimit = 0;
    this.buildMs = performance.now() - t0;
  }

  _buildPDBs() {
    const d = this.defs;
    const bit = (k) => 1 << k;
    const bSeeds = (rNeed, lNeed, bNeed) => {
      const seeds = [];
      for (let r = 0; r < N_T; r++) {
        const mr = TRIPLE_MASK[r];
        if ((mr & rNeed) !== rNeed) continue;
        for (let l = 0; l < N_T; l++) {
          const ml = TRIPLE_MASK[l];
          if ((ml & lNeed) !== lNeed || (ml & mr)) continue;
          for (let b = 0; b < N_T; b++) {
            const mb = TRIPLE_MASK[b];
            if ((mb & bNeed) !== bNeed || (mb & (mr | ml))) continue;
            seeds.push((r * N_T + l) * N_T + b);
          }
        }
      }
      return seeds;
    };
    const [hU, hF, hBR] = d.aHome;
    this.p = {
      a1: bfs1(N_T, this.aMT, [hU]),
      a2: bfsPair(N_T, this.aMT, N_T, this.aMT, [hU * N_T + hF], 18480),
      a3: bfsTriple(this.aMT, [(hU * N_T + hF) * N_T + hBR]),
      bF: bfsTriple(this.bMT, bSeeds(bit(d.b.R1), bit(d.b.L1), bit(d.b.B1) | bit(d.b.B2))),
      bL: bfsTriple(this.bMT, bSeeds(bit(d.b.R1) | bit(d.b.R2), bit(d.b.L1) | bit(d.b.L2), bit(d.b.B1) | bit(d.b.B2))),
      c2: cornerSubsetPDB(this.corner, d.cornersF2T),
      c3: cornerSubsetPDB(this.corner, d.cornersLBT),
      e1: bfs1(N_E3, this.eMT, [rankE3(...d.eFC)]),
      e2: bfs1(N_E3, this.eMT, [rankE3(...d.eSC)]),
      e6: bfsPair(N_E3, this.eMT, N_E3, this.eMT,
        [rankE3(d.eL2C[0], d.eL2C[1], d.eL2C[2]) * N_E3 + rankE3(d.eL2C[3], d.eL2C[4], d.eL2C[5])], 665280),
    };
  }

  // the 24 ways to hold the puzzle, and the fewest Uv/T tokens between them
  _buildOrientations() {
    const O = C.orientationPerm;
    this.oriIdx = new Map(O.map((p, i) => [permKey(p), i]));
    this.oriInv = O.map((p) => C.inverse(p));
    this.idOri = this.oriIdx.get(permKey(C.identityPerm()));
    this.rotPath = [];
    for (let s = 0; s < 24; s++) {
      const path = new Array(24).fill(null);
      path[s] = [];
      const queue = [s];
      for (let qi = 0; qi < queue.length; qi++) {
        const o = queue[qi];
        for (const t of ROT_TOKENS) {
          const o2 = this.oriIdx.get(permKey(C.compose(O[o], C.movePerm[t])));
          if (path[o2] === null) { path[o2] = [...path[o], t]; queue.push(o2); }
        }
      }
      this.rotPath.push(path);
    }
  }

  // L3T table: Dijkstra (by face-move count) backwards from solved over the
  // states reachable with the method's algorithms, every orientation allowed.
  // During L3T only the last layer (D in the solving frame) and the three
  // bottom triangles may differ from solved.
  _buildL3T() {
    const region = new Uint8Array(72);
    for (const i of C.moveMoving[FACE.D * 2]) region[i] = 1;
    for (const k of this.defs.bottomSlots) region[C.centerBIdx[k]] = 1;
    const rIdx = [];
    for (let i = 0; i < 72; i++) if (region[i]) rIdx.push(i);
    const rPos = new Int8Array(72).fill(-1);
    rIdx.forEach((fi, a) => { rPos[fi] = a; });
    const S = C.SOLVED_STATE;

    const byPerm = new Map();
    L3T_MACROS.forEach((mac, mi) => {
      const mp = C.permOfMoves(mac.moves);
      for (let o = 0; o < 24; o++) {
        const q = C.compose(C.compose(C.orientationPerm[o], mp), this.oriInv[o]);
        let ok = true;
        for (let i = 0; i < 72 && ok; i++) {
          if (region[i]) continue;
          const j = q[i];
          if (region[j] || S[j] !== S[i]) ok = false;
        }
        if (!ok) continue;
        const key = permKey(q);
        let e = byPerm.get(key);
        if (!e) {
          const fwd = new Uint8Array(rIdx.length), back = new Uint8Array(rIdx.length);
          rIdx.forEach((fi, a) => { fwd[a] = rPos[q[fi]]; });
          fwd.forEach((b, a) => { back[b] = a; });
          e = { fwd, back, cost: mac.moves.length, real: [] };
          byPerm.set(key, e);
        }
        // prefer the doc's main grip (last layer on top, U turns, standard
        // sledge/hedge); sideways flips / R-face turns only when they save
        // real rotations
        e.real.push({ o, mi, pen: (mac.sideways ? 0.45 : 0) + (mac.notation[0] === 'R' && mac.moves.length === 1 ? 0.3 : 0) });
      }
    });
    const edges = [...byPerm.values()];
    if (!edges.some((e) => e.cost > 1)) throw new Error('L3T: no algorithm preserves the solved part');

    const n = rIdx.length;
    const solvedR = Uint8Array.from(rIdx, (fi) => S[fi]);
    const dist = new Map([[permKey(solvedR), 0]]);
    const next = new Map();
    const buckets = [[solvedR]];
    for (let cost = 0; cost < buckets.length; cost++) {
      const bucket = buckets[cost];
      if (!bucket) continue;
      for (const s of bucket) {
        if (dist.get(permKey(s)) !== cost) continue;
        edges.forEach((e, ei) => {
          const s2 = new Uint8Array(n);
          for (let a = 0; a < n; a++) s2[e.back[a]] = s[a];
          const k2 = permKey(s2), c2 = cost + e.cost;
          const old = dist.get(k2);
          if (old === undefined || c2 < old) {
            dist.set(k2, c2);
            next.set(k2, ei);
            (buckets[c2] ||= []).push(s2);
          }
        });
      }
    }
    this.l3t = { rIdx, edges, dist, next };
  }

  _l3t(p) {
    const { rIdx, edges, dist, next } = this.l3t;
    const st = C.stateOfPerm(p);
    let s = Uint8Array.from(rIdx, (fi) => st[fi]);
    let key = permKey(s);
    if (!dist.has(key)) return null;
    const steps = [];
    while (dist.get(key) > 0) {
      const e = edges[next.get(key)];
      steps.push(e);
      const s2 = new Uint8Array(s.length);
      for (let a = 0; a < s.length; a++) s2[e.fwd[a]] = s[a];
      s = s2;
      key = permKey(s);
    }
    // pick one execution per step so the whole thing needs the fewest rotations
    let prev = new Map([[this.idOri, { cost: 0 }]]);
    const layers = [];
    for (const e of steps) {
      const cur = new Map();
      for (const r of e.real) {
        let best = null;
        for (const [o, sv] of prev) {
          const c = sv.cost + this.rotPath[o][r.o].length + r.pen;
          if (!best || c < best.cost) best = { cost: c, from: o, real: r };
        }
        const ex = cur.get(r.o);
        if (!ex || best.cost < ex.cost) cur.set(r.o, best);
      }
      layers.push(cur);
      prev = cur;
    }
    let o = this.idOri;
    if (layers.length) {
      let bestCost = Infinity;
      for (const [k, sv] of prev) if (sv.cost < bestCost) { bestCost = sv.cost; o = k; }
    }
    const chosen = [];
    for (let i = layers.length - 1; i >= 0; i--) {
      const sv = layers[i].get(o);
      chosen.push(sv.real);
      o = sv.from;
    }
    chosen.reverse();
    const moves = [], parts = [];
    let cur = this.idOri;
    for (const r of chosen) {
      const rot = this.rotPath[cur][r.o];
      if (rot.length) { moves.push(...rot); parts.push(formatTokens(rot)); }
      const mac = L3T_MACROS[r.mi];
      moves.push(...mac.moves);
      parts.push(mac.moves.length > 1 ? `(${mac.notation})` : mac.notation);
      cur = r.o;
    }
    return { moves, notation: parts.join(' ') };
  }

  // ------------------------------------------------------- intuitive stages
  _coords(state) {
    const cf = C.cornerFaceletIdx;
    const v = new Uint8Array(24);
    for (let k = 0; k < 24; k++) v[k] = state[cf[k]];
    const c = this.corner.idOf.get(String.fromCharCode(...v));
    if (c === undefined) throw new Error('unreachable corner configuration');
    const mA = [0, 0, 0, 0], mB = [0, 0, 0, 0];
    for (let k = 0; k < 12; k++) {
      mA[C.centerAColorOf[state[C.centerAIdx[k]]]] |= 1 << k;
      mB[C.centerBColorOf[state[C.centerBIdx[k]]]] |= 1 << k;
    }
    const w = C.edgePermOfState(state);
    const { eFC, eSC, eL2C } = this.defs;
    const bc = C.centerBColorOf; // R, L, B colour triples (D's is implied)
    return {
      c,
      tU: TRIPLE_RANK[mA[0]], tF: TRIPLE_RANK[mA[1]], tBR: TRIPLE_RANK[mA[2]],
      tR: TRIPLE_RANK[mB[bc[FACE.R]]], tL: TRIPLE_RANK[mB[bc[FACE.L]]], tB: TRIPLE_RANK[mB[bc[FACE.B]]],
      t1: rankE3(w[eFC[0]], w[eFC[1]], w[eFC[2]]),
      t2: rankE3(w[eSC[0]], w[eSC[1]], w[eSC[2]]),
      t3: rankE3(w[eL2C[0]], w[eL2C[1]], w[eL2C[2]]),
      t4: rankE3(w[eL2C[3]], w[eL2C[4]], w[eL2C[5]]),
    };
  }

  _h(fl, o) {
    const P = this.p;
    let h = 0;
    const mx = (v) => { if (v > h) h = v; };
    if (fl & H_C2) mx(P.c2[o.c]);
    if (fl & H_C3) mx(P.c3[o.c]);
    if (fl & H_A1) mx(P.a1[o.tU]);
    if (fl & H_A2) mx(P.a2[o.tU * N_T + o.tF]);
    if (fl & H_A3) mx(P.a3[(o.tU * N_T + o.tF) * N_T + o.tBR]);
    if (fl & H_BF) mx(P.bF[(o.tR * N_T + o.tL) * N_T + o.tB]);
    if (fl & H_BL) mx(P.bL[(o.tR * N_T + o.tL) * N_T + o.tB]);
    if (fl & H_E1) mx(P.e1[o.t1]);
    if (fl & H_E2) mx(P.e2[o.t2]);
    if (fl & H_E6) mx(P.e6[o.t3 * N_E3 + o.t4]);
    return h;
  }

  // weighted IDA* (prune on 8g + w8·h > bound8; w8 = 8 is exact)
  _dfs(c, tU, tF, tBR, tR, tL, tB, t1, t2, t3, t4, g, bound8, lastFace) {
    this.nodes++;
    if ((this.nodes & 0x3ffff) === 0) {
      if (this.deadline && performance.now() > this.deadline) throw new TimeUp();
      if (this.stageLimit && this.nodes > this.stageLimit) throw STAGE_ABORT;
    }
    const P = this.p, fl = this.flags, g8 = g << 3, w8 = this.w8;
    let h = 0, v, f8;
    if (fl & H_C2) { v = P.c2[c]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_C3) { v = P.c3[c]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_A1) { v = P.a1[tU]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_A2) { v = P.a2[tU * N_T + tF]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_A3) { v = P.a3[(tU * N_T + tF) * N_T + tBR]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_BF) { v = P.bF[(tR * N_T + tL) * N_T + tB]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_BL) { v = P.bL[(tR * N_T + tL) * N_T + tB]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_E1) { v = P.e1[t1]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_E2) { v = P.e2[t2]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (fl & H_E6) { v = P.e6[t3 * N_E3 + t4]; f8 = g8 + w8 * v; if (f8 > bound8) { if (f8 < this.next8) this.next8 = f8; return false; } if (v > h) h = v; }
    if (h === 0) { this.solLen = g; return true; }
    const c8 = (g + 1) << 3;
    if (c8 > bound8) { if (c8 < this.next8) this.next8 = c8; return false; }
    const cMT = this.corner.mt, aMT = this.aMT, bMT = this.bMT, eMT = this.eMT;
    const needC = fl & (H_C2 | H_C3), needF = fl & (H_A2 | H_A3), needBR = fl & H_A3;
    const needB = fl & (H_BF | H_BL), need2 = fl & H_E2, need6 = fl & H_E6;
    const mo = this.moveOrder;
    for (let mi = 0; mi < 16; mi++) {
      const m = mo[mi], f = m >> 1;
      if (f === lastFace) continue;
      if (C.OPPOSITE_FACE[f] === lastFace && f > lastFace) continue;
      this.path[g] = m;
      if (this._dfs(
        needC ? cMT[c * 16 + m] : c,
        aMT[tU * 16 + m], needF ? aMT[tF * 16 + m] : tF, needBR ? aMT[tBR * 16 + m] : tBR,
        needB ? bMT[tR * 16 + m] : tR, needB ? bMT[tL * 16 + m] : tL, needB ? bMT[tB * 16 + m] : tB,
        eMT[t1 * 16 + m], need2 ? eMT[t2 * 16 + m] : t2,
        need6 ? eMT[t3 * 16 + m] : t3, need6 ? eMT[t4 * 16 + m] : t4,
        g + 1, bound8, f)) return true;
    }
    return false;
  }

  _stage(o, k, moveOrder, w) {
    this.flags = STAGE_FLAGS[k];
    this.moveOrder = moveOrder;
    const h0 = this._h(this.flags, o);
    if (h0 === 0) return [];
    this.w8 = Math.round(w * 8);
    let bound8 = h0 * this.w8;
    // exact first; a node cap escalates the weight (the last try is uncapped,
    // and IDA* is complete, so a stage always finishes)
    this.stageLimit = w >= 1.9 ? 0 : this.nodes + 25e6;
    try {
      while (bound8 <= 40 * 8) {
        this.solLen = -1;
        this.next8 = Infinity;
        if (this._dfs(o.c, o.tU, o.tF, o.tBR, o.tR, o.tL, o.tB, o.t1, o.t2, o.t3, o.t4, 0, bound8, -1)) {
          return Array.from(this.path.subarray(0, this.solLen));
        }
        if (this.next8 === Infinity) break;
        bound8 = Math.max(this.next8, bound8 + (w > 1 ? this.w8 : 0));
      }
    } catch (e) {
      if (e === STAGE_ABORT) return this._stage(o, k, moveOrder, w + 0.3);
      throw e;
    } finally {
      this.stageLimit = 0;
    }
    throw new Error(`stage ${STAGE_NAMES[k]} exhausted`);
  }

  _pickFrames(perm) {
    const scored = C.rotationPerm.map((rot, i) => {
      const o = this._coords(C.stateOfPerm(C.compose(perm, rot)));
      let score = 0;
      for (let k = 0; k < 5; k++) score += this._h(STAGE_FLAGS[k], o) * (5 - k);
      return [score, i];
    });
    scored.sort((a, b) => a[0] - b[0]);
    return scored.map(([, i]) => i);
  }

  _pipeline(perm, frameIdx, moveOrder, w) {
    let p = C.compose(perm, C.rotationPerm[frameIdx]);
    const stages = [];
    for (let k = 0; k < 5; k++) {
      this.curStage = STAGE_NAMES[k];
      const moves = this._stage(this._coords(C.stateOfPerm(p)), k, moveOrder, w);
      for (const m of moves) p = C.compose(p, C.movePerm[m]);
      stages.push({ name: STAGE_NAMES[k], moves, notation: C.formatMoves(moves) });
    }
    const l3t = this._l3t(p);
    if (!l3t) throw new Error('L3T case missing from the algorithm table');
    stages.push({ name: 'L3T', moves: l3t.moves, notation: l3t.notation });
    return { inspection: this.rotTokens[frameIdx], stages };
  }

  solve(perm, { budgetMs = 3000, onProgress = null } = {}) {
    const t0 = performance.now();
    this.nodes = 0;
    const faceCount = (ms) => ms.filter((m) => !C.isRotationMove(m)).length;
    const len = (r) => r.stages.reduce((n, s) => n + faceCount(s.moves), 0);
    if (C.isSolvedAnyOrientation(C.stateOfPerm(perm))) {
      return { inspection: [], stages: [], moves: [], notation: '', length: 0, nodes: 0, ms: 0, runs: 0 };
    }
    const frames = this._pickFrames(perm);
    // first run: slightly greedy so a solution appears fast (generous safety
    // deadline); the rest of the budget tries other grips with exact stages
    this.deadline = t0 + Math.max(budgetMs * 6, 30000);
    let best = this._pipeline(perm, frames[0], ALL_MOVES, 1.15);
    let runs = 1;
    if (onProgress) onProgress({ best: len(best), runs });
    this.deadline = t0 + budgetMs;
    try {
      while (performance.now() < this.deadline - 30) {
        const order = ALL_MOVES.slice();
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        const cand = this._pipeline(perm, frames[runs % 12], order, runs % 2 ? 1.0 : 1.15);
        runs++;
        if (len(cand) < len(best)) {
          best = cand;
          if (onProgress) onProgress({ best: len(best), runs });
        }
      }
    } catch (e) {
      if (!(e instanceof TimeUp)) throw e;
    }
    this.deadline = 0;
    const moves = [...best.inspection, ...best.stages.flatMap((s) => s.moves)];
    let p = perm;
    for (const m of moves) p = C.compose(p, C.movePerm[m]);
    if (!C.isSolvedAnyOrientation(C.stateOfPerm(p))) throw new Error('Bencisco solver produced a bad solution');
    const lines = [];
    if (best.inspection.length) lines.push(`${formatTokens(best.inspection)} // inspection`);
    for (const s of best.stages) {
      if (s.moves.length) lines.push(`${s.notation} // ${s.name} (${faceCount(s.moves)})`);
    }
    return {
      inspection: best.inspection,
      stages: best.stages.map((s) => ({ name: s.name, tokens: s.moves.length, count: faceCount(s.moves) })),
      moves, notation: lines.join('\n'), length: len(best),
      nodes: this.nodes, ms: performance.now() - t0, runs,
    };
  }
}
