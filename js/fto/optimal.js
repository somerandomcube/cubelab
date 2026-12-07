// Optimal partial-state FTO solver — "Cube Explorer for FTO".
//
// Input: start colours (72 facelets, BLANK = unknown / don't care), a goal,
// an orientation mode and a set of allowed faces. Goals:
//   painted   every painted sticker must end on a position of its own colour
//             (blank stickers are free) — e.g. keep only the white first-center
//             pieces painted to solve just the first center
//   slots     the listed positions must end showing their solved colour (e.g.
//             a Bencisco stage: same-coloured triangles are interchangeable, so
//             "this slot shows red" is not expressible by painting pieces)
// Orientation: fixed, or any of the 12 orientations reachable by face turns.
//
// The FTO group is the direct product of its piece orbits (corners, edges,
// A-triangles, B-triangles), so each orbit is analysed on its own:
//   corners    sticker colour vectors, enumerated from the start (≤ 11520)
//   triangles  multiset arrangements of the 12 slots, ranked (≤ 369600)
//   edges      positions of painted edge pieces, in chunks of ≤ 6 (≤ 665280)
// Each orbit gets an exact pattern database of the distance to its part of the
// goal; feasibility is checked per orbit before searching (impossible paint is
// reported instead of searched forever). Search: IDA* (move-optimal in 120°
// face turns), collecting every optimal solution it can within a time budget.

import * as C from './core.js';

export const BLANK = 8;
const N_MOVES = 16;

const FACT = [1];
for (let i = 1; i <= 12; i++) FACT.push(FACT[i - 1] * i);
const POP = new Uint8Array(1 << 12);
for (let i = 1; i < 1 << 12; i++) POP[i] = POP[i >> 1] + (i & 1);

// ------------------------------------------------------------ orbit layout
const CORNER_SLOTS = C.cornerFaceletIdx;               // 24 sticker positions
const CORNER_DST = (() => {
  const slotOf = new Int8Array(72).fill(-1);
  CORNER_SLOTS.forEach((fi, k) => { slotOf[fi] = k; });
  return C.movePerm.slice(0, N_MOVES).map((p) => Uint8Array.from(CORNER_SLOTS, (fi) => slotOf[p[fi]]));
})();
const isA = (fi) => C.CLASS_A_FACES.includes(C.facelets[fi].face);
// edge position e: [A-face sticker, B-face sticker]; edges never flip on an FTO
const EDGE_STK = C.edgePositions.map(([f1, f2]) => (isA(f1) ? [f1, f2] : [f2, f1]));
const EDGE_DST = C.moveEdgeDst.slice(0, N_MOVES);
const EDGE_BYTE = EDGE_DST.map((d) => {
  const t = new Uint8Array(256);
  for (let x = 0; x < 256; x++) {
    const lo = x & 15, hi = x >> 4;
    t[x] = (lo < 12 ? d[lo] : lo) | ((hi < 12 ? d[hi] : hi) << 4);
  }
  return t;
});
const CENTER_ORBITS = [
  { name: 'A', slots: C.centerAIdx, dst: C.moveCenterADst.slice(0, N_MOVES) },
  { name: 'B', slots: C.centerBIdx, dst: C.moveCenterBDst.slice(0, N_MOVES) },
];

// --------------------------------------------- multiset arrangement ranking
function multiRanker(counts) {
  const s = counts.length;
  const n = counts.reduce((a, b) => a + b, 0);
  let size = FACT[n];
  for (const c of counts) size /= FACT[c];
  const cnt = new Uint8Array(s);
  return {
    size,
    rank(vec) {
      cnt.set(counts);
      let m = n, M = size, r = 0;
      for (let i = 0; i < n; i++) {
        const v = vec[i];
        for (let t = 0; t < v; t++) if (cnt[t]) r += M * cnt[t] / m;
        M = M * cnt[v] / m;
        cnt[v]--; m--;
      }
      return r;
    },
    unrank(r, out) {
      cnt.set(counts);
      let m = n, M = size;
      for (let i = 0; i < n; i++) {
        for (let v = 0; v < s; v++) {
          if (!cnt[v]) continue;
          const block = M * cnt[v] / m;
          if (r < block) { out[i] = v; M = block; cnt[v]--; m--; break; }
          r -= block;
        }
      }
      return out;
    },
  };
}

// ordered k-tuples of distinct edge positions, packed one nibble each
const P12 = (k) => { let p = 1; for (let i = 0; i < k; i++) p *= 12 - i; return p; };
function rankPacked(s, k) {
  let used = 0, r = 0;
  for (let i = 0; i < k; i++) {
    const p = (s >>> (i * 4)) & 15;
    r = r * (12 - i) + p - POP[used & ((1 << p) - 1)];
    used |= 1 << p;
  }
  return r;
}
function unrankPacked(r, k) {
  const d = new Array(k);
  for (let i = k - 1; i >= 0; i--) { d[i] = r % (12 - i); r = Math.floor(r / (12 - i)); }
  const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let s = 0;
  for (let i = 0; i < k; i++) s |= avail.splice(d[i], 1)[0] << (i * 4);
  return s >>> 0;
}
const applyPacked = (m, s) => {
  const t = EDGE_BYTE[m];
  return (t[s & 255] | (t[(s >>> 8) & 255] << 8) | (t[(s >>> 16) & 255] << 16)) >>> 0;
};

// center move tables depend only on the colour multiset: cache them
const centerTableCache = new Map();
// pattern databases keyed by their exact goal, reused across solves
const PDB_STORE = new Map();

function bfsTable(size, mt, seeds, moves) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  for (const s of seeds) if (dist[s] === 255) { dist[s] = 0; queue[tail++] = s; }
  while (head < tail) {
    const r = queue[head++], d = dist[r] + 1, base = r * N_MOVES;
    for (const m of moves) {
      const r2 = mt[base + m];
      if (dist[r2] === 255) { dist[r2] = d; queue[tail++] = r2; }
    }
  }
  return dist;
}

// ------------------------------------------------- Bencisco stage targets
// Cumulative target facelets per stage, from cubing.js's FTO stickering masks
// ("Bencisco" group), evaluated on pieces: a piece "is in X" when it lies in
// the turning layer of face X.
//   fc  = U∖(F∪BL∪BR)   f2t = U∖F   sc = f2t ∪ F∖(U∪BL∪BR)
//   l2c = ¬(U∩F ∪ F∩BL ∪ F∩BR ∪ BL∩BR)   lbt = ¬(F∩BL ∪ F∩BR ∪ BL∩BR)
export const STAGES = ['FC', 'F2T', 'SC', 'L2C', 'LBT', 'L3T'];
export const STAGE_SLOTS = (() => {
  const pieces = [];
  const byVertex = new Map();
  for (let i = 0; i < 72; i++) {
    const f = C.facelets[i];
    if (f.type === 'x') pieces.push([i]);
    else if (f.type === 'c') {
      const ax = f.centroid.map(Math.abs), k = ax.indexOf(Math.max(...ax));
      const key = `${k},${Math.sign(f.centroid[k])}`;
      if (!byVertex.has(key)) byVertex.set(key, []);
      byVertex.get(key).push(i);
    }
  }
  pieces.push(...byVertex.values(), ...C.edgePositions);
  const F = Object.fromEntries(C.FACE_NAMES.map((n, i) => [n, i]));
  const masks = [
    (p) => p.U && !(p.F || p.BL || p.BR),
    (p) => p.U && !p.F,
    (p) => (p.U && !p.F) || (p.F && !(p.U || p.BL || p.BR)),
    (p) => !((p.U && p.F) || (p.F && p.BL) || (p.F && p.BR) || (p.BL && p.BR)),
    (p) => !((p.F && p.BL) || (p.F && p.BR) || (p.BL && p.BR)),
    () => true,
  ];
  return masks.map((mask) => {
    const slots = [];
    for (const piece of pieces) {
      const p = {};
      for (const name of ['U', 'F', 'BL', 'BR']) p[name] = piece.some((fi) => C.moveMoving[F[name] * 2].includes(fi));
      if (mask(p)) slots.push(...piece);
    }
    return slots.sort((a, b) => a - b);
  });
})();

// ---------------------------------------------------------------- the goal
// target[ρ] = facelet colours of the solved puzzle in orientation ρ
const TETRA = C.solvedStatesModRotation;

function makeGoal(start, goal, anyOrientation) {
  const req = new Uint8Array(72);
  if (goal.kind === 'slots') for (const j of goal.slots) req[j] = 1;
  return {
    kind: goal.kind,
    req,
    rhos: anyOrientation ? TETRA.map((_, i) => i) : [0],
    // slot goals: a colour no target slot can ever ask for is as good as blank
    // (exact, and it shrinks the tables — e.g. only white matters for FC)
    useful(orbitSlots, rhos) {
      if (this.kind !== 'slots') return null;
      const set = new Set();
      for (const fi of orbitSlots) if (req[fi]) for (const r of rhos) set.add(TETRA[r][fi]);
      return set;
    },
    // may colour `col` end at facelet j (target t)?
    ok(col, j, t) {
      if (this.kind === 'painted') return col === BLANK || col === t[j];
      return !req[j] || col === t[j];
    },
  };
}

export function goalHolds(colors, goal) {
  for (const r of goal.rhos) {
    const t = TETRA[r];
    let ok = true;
    for (let j = 0; j < 72 && ok; j++) ok = goal.ok(colors[j], j, t);
    if (ok) return r;
  }
  return -1;
}

// ----------------------------------------------------------- components
// Each returns { coord0, step(coord, m), perRho: Map(rho → pdb) | union pdb,
// lookup(coord) → index } plus a feasibility verdict per ρ.

function cornerComponent(start, goal, moves) {
  const useful = goal.useful(CORNER_SLOTS, goal.rhos);
  const vec0 = Uint8Array.from(CORNER_SLOTS, (fi) => (useful && !useful.has(start[fi]) ? BLANK : start[fi]));
  const constrained = CORNER_SLOTS.some((fi) => (goal.kind === 'painted' ? start[fi] !== BLANK : goal.req[fi]));
  if (!constrained) return null;
  const key = (v) => String.fromCharCode(...v);
  const idOf = new Map([[key(vec0), 0]]);
  const vecs = [vec0];
  const rows = [];
  for (let q = 0; q < vecs.length; q++) {
    const v = vecs[q], row = new Int32Array(N_MOVES).fill(-1);
    for (const m of moves) {
      const d = CORNER_DST[m], v2 = new Uint8Array(24);
      for (let k = 0; k < 24; k++) v2[d[k]] = v[k];
      const k2 = key(v2);
      let id = idOf.get(k2);
      if (id === undefined) { id = vecs.length; idOf.set(k2, id); vecs.push(v2); }
      row[m] = id;
    }
    rows.push(row);
  }
  const n = vecs.length;
  const mt = new Int32Array(n * N_MOVES);
  rows.forEach((row, i) => mt.set(row, i * N_MOVES));
  const pdbFor = (rho) => {
    const t = TETRA[rho], seeds = [];
    for (let s = 0; s < n; s++) {
      const v = vecs[s];
      let ok = true;
      for (let k = 0; k < 24 && ok; k++) ok = goal.ok(v[k], CORNER_SLOTS[k], t);
      if (ok) seeds.push(s);
    }
    return seeds.length ? bfsTable(n, mt, seeds, moves) : null;
  };
  return { name: 'corners', size: n, coord0: 0, mt, pdbFor, sig: (rho) => `c${rho}` };
}

function centerComponent(orbit, start, goal, moves) {
  const useful = goal.useful(orbit.slots, goal.rhos);
  const colsAt = Array.from(orbit.slots, (fi) => (useful && !useful.has(start[fi]) ? BLANK : start[fi]));
  const constrained = orbit.slots.some((fi, k) => (goal.kind === 'painted' ? colsAt[k] !== BLANK : goal.req[fi]));
  if (!constrained) return null;
  const symbols = [...new Set(colsAt)].sort((a, b) => a - b);
  const symOf = new Int8Array(9).fill(-1);
  symbols.forEach((c, i) => { symOf[c] = i; });
  const counts = symbols.map((c) => colsAt.filter((x) => x === c).length);
  const R = multiRanker(counts);
  const tkey = `${orbit.name}:${counts.join(',')}`;
  let mt = centerTableCache.get(tkey);
  if (!mt) {
    mt = new Int32Array(R.size * N_MOVES);
    const v = new Uint8Array(12), v2 = new Uint8Array(12);
    for (let r = 0; r < R.size; r++) {
      R.unrank(r, v);
      for (let m = 0; m < N_MOVES; m++) {
        const d = orbit.dst[m];
        for (let k = 0; k < 12; k++) v2[d[k]] = v[k];
        mt[r * N_MOVES + m] = R.rank(v2);
      }
    }
    if (centerTableCache.size > 6) centerTableCache.clear();
    centerTableCache.set(tkey, mt);
  }
  const coord0 = R.rank(Uint8Array.from(colsAt, (c) => symOf[c]));
  const pdbFor = (rho) => {
    const t = TETRA[rho], seeds = [], v = new Uint8Array(12);
    // allowed symbols per slot under ρ, as bitmasks
    const allow = Array.from(orbit.slots, (fi) => {
      let mask = 0;
      symbols.forEach((c, i) => { if (goal.ok(c, fi, t)) mask |= 1 << i; });
      return mask;
    });
    for (let r = 0; r < R.size; r++) {
      R.unrank(r, v);
      let ok = true;
      for (let k = 0; k < 12 && ok; k++) ok = (allow[k] >> v[k]) & 1;
      if (ok) seeds.push(r);
    }
    return seeds.length ? bfsTable(R.size, mt, seeds, moves) : null;
  };
  const sig = (rho) => `${tkey}:${symbols}:${orbit.slots.map((fi) => symbols.map((c) => (goal.ok(c, fi, TETRA[rho]) ? 1 : 0)).join('')).join('|')}:${moves}`;
  return { name: `${orbit.name}-triangles`, size: R.size, coord0, mt, pdbFor, sig };
}

// edge tokens: painted edge pieces (or, for slot goals, pieces that can fill a
// required slot under some orientation)
function edgeTokens(start, goal) {
  const tokens = [];
  for (let e = 0; e < 12; e++) {
    const [fa, fb] = EDGE_STK[e];
    const a = start[fa], b = start[fb];
    if (a === BLANK && b === BLANK) continue;
    tokens.push({ pos0: e, a, b });
  }
  if (goal.kind === 'painted') return tokens;
  const reqPositions = [];
  for (let e = 0; e < 12; e++) {
    const [fa, fb] = EDGE_STK[e];
    if (goal.req[fa] || goal.req[fb]) reqPositions.push(e);
  }
  const fits = (tok, e, t) => {
    const [fa, fb] = EDGE_STK[e];
    return (!goal.req[fa] || tok.a === t[fa]) && (!goal.req[fb] || tok.b === t[fb]);
  };
  return tokens.filter((tok) => goal.rhos.some((r) => reqPositions.some((e) => fits(tok, e, TETRA[r]))));
}

function edgeComponents(start, goal, moves) {
  const tokens = edgeTokens(start, goal);
  if (!tokens.length) return [];
  // identical tokens adjacent, then chunks of ≤ 6 that never split a group
  tokens.sort((x, y) => (x.a - y.a) || (x.b - y.b) || (x.pos0 - y.pos0));
  const groups = [];
  for (const tok of tokens) {
    const g = groups[groups.length - 1];
    if (g && g[0].a === tok.a && g[0].b === tok.b) g.push(tok); else groups.push([tok]);
  }
  const chunks = [];
  let cur = [];
  for (const g of groups) {
    if (cur.length + g.length > 6 && cur.length) { chunks.push(cur); cur = []; }
    cur.push(...g);
  }
  if (cur.length) chunks.push(cur);

  // slot goals: which chunk owns each required position (all fitting tokens in it)
  const fits = (tok, e, t) => {
    const [fa, fb] = EDGE_STK[e];
    return (!goal.req[fa] || tok.a === t[fa]) && (!goal.req[fb] || tok.b === t[fb]);
  };
  return chunks.map((chunk, ci) => {
    const k = chunk.length;
    const size = P12(k);
    // canonical order inside identical groups
    const runs = [];
    for (let i = 0; i < k;) {
      let j = i + 1;
      while (j < k && chunk[j].a === chunk[i].a && chunk[j].b === chunk[i].b) j++;
      if (j - i > 1) runs.push([i, j - i]);
      i = j;
    }
    const canon = (s) => {
      for (const [i0, len] of runs) {
        const ps = [];
        for (let i = 0; i < len; i++) ps.push((s >>> ((i0 + i) * 4)) & 15);
        ps.sort((x, y) => x - y);
        for (let i = 0; i < len; i++) s = (s & ~(15 << ((i0 + i) * 4))) | (ps[i] << ((i0 + i) * 4));
      }
      return s >>> 0;
    };
    let s0 = 0;
    chunk.forEach((tok, i) => { s0 |= tok.pos0 << (i * 4); });
    s0 = canon(s0 >>> 0);
    const isCanon = (s) => canon(s) === s;
    // the chunk's goal under ρ, precomputed: painted goals → allowed positions
    // per token; slot goals → required positions this chunk alone can fill
    const prep = (rho) => {
      const t = TETRA[rho];
      if (goal.kind === 'painted') {
        return {
          allow: chunk.map((tok) => {
            let mask = 0;
            for (let e = 0; e < 12; e++) {
              const [fa, fb] = EDGE_STK[e];
              if ((tok.a === BLANK || tok.a === t[fa]) && (tok.b === BLANK || tok.b === t[fb])) mask |= 1 << e;
            }
            return mask;
          }),
        };
      }
      const need = [];
      for (let e = 0; e < 12; e++) {
        const [fa, fb] = EDGE_STK[e];
        if (!goal.req[fa] && !goal.req[fb]) continue;
        const owners = tokens.filter((tok) => fits(tok, e, t));
        if (!owners.length) return null; // nothing can fill it under ρ
        if (!owners.every((tok) => chunk.includes(tok))) continue; // another chunk may fill it
        let mask = 0;
        chunk.forEach((tok, i) => { if (fits(tok, e, t)) mask |= 1 << i; });
        need.push([e, mask]);
      }
      return { need };
    };
    const holds = (s, p) => {
      if (p.allow) {
        for (let i = 0; i < k; i++) if (!((p.allow[i] >> ((s >>> (i * 4)) & 15)) & 1)) return false;
        return true;
      }
      for (const [e, mask] of p.need) {
        let filled = false;
        for (let i = 0; i < k && !filled; i++) filled = ((mask >> i) & 1) === 1 && ((s >>> (i * 4)) & 15) === e;
        if (!filled) return false;
      }
      return true;
    };
    const pdbFor = (rhoList) => {
      const preps = rhoList.map(prep).filter(Boolean);
      if (!preps.length) return null;
      const dist = new Uint8Array(size).fill(255);
      const queue = new Int32Array(size);
      let head = 0, tail = 0;
      for (let r = 0; r < size; r++) {
        const s = unrankPacked(r, k);
        if (!isCanon(s)) continue;
        if (preps.some((p) => holds(s, p)) && dist[r] === 255) { dist[r] = 0; queue[tail++] = s; }
      }
      if (!tail) return null;
      while (head < tail) {
        const s = queue[head++], d = dist[rankPacked(s, k)] + 1;
        for (const m of moves) {
          const s2 = runs.length ? canon(applyPacked(m, s)) : applyPacked(m, s);
          const r2 = rankPacked(s2, k);
          if (dist[r2] === 255) { dist[r2] = d; queue[tail++] = s2; }
        }
      }
      return dist;
    };
    // identifies this chunk's goal under ρ (tokens + what every position asks
    // for), so identical tables are shared across orientations and solves
    const types = (list) => list.map((tok) => `${tok.a}${tok.b}`).join('');
    const sig = (rho) => {
      const t = TETRA[rho];
      return `E:${goal.kind}:${types(chunk)}:${goal.kind === 'slots' ? types(tokens) : ''}:` +
        EDGE_STK.map(([fa, fb]) => `${t[fa]}${t[fb]}${goal.req[fa] ? 1 : 0}${goal.req[fb] ? 1 : 0}`).join('') + `:${moves}`;
    };
    return { name: `edges#${ci + 1}`, size, k, coord0: s0, canon: runs.length ? canon : null, pdbFor, sig, chunk, tokens };
  });
}

// global edge feasibility per ρ: a matching of tokens to positions (and
// permutation parity when every edge is fully known)
function edgesFeasible(start, goal, rho) {
  const t = TETRA[rho];
  const tokens = edgeTokens(start, goal);
  const adj = [];
  if (goal.kind === 'painted') {
    for (const tok of tokens) {
      const ok = [];
      for (let e = 0; e < 12; e++) {
        const [fa, fb] = EDGE_STK[e];
        if ((tok.a === BLANK || tok.a === t[fa]) && (tok.b === BLANK || tok.b === t[fb])) ok.push(e);
      }
      adj.push(ok);
    }
  } else {
    // required positions → tokens that fit them
    for (let e = 0; e < 12; e++) {
      const [fa, fb] = EDGE_STK[e];
      if (!goal.req[fa] && !goal.req[fb]) continue;
      const ok = [];
      tokens.forEach((tok, i) => {
        if ((!goal.req[fa] || tok.a === t[fa]) && (!goal.req[fb] || tok.b === t[fb])) ok.push(i);
      });
      adj.push(ok);
    }
  }
  // bipartite matching (left = adj rows)
  const matchR = new Map();
  const tryKuhn = (u, seen) => {
    for (const v of adj[u]) {
      if (seen.has(v)) continue;
      seen.add(v);
      if (!matchR.has(v) || tryKuhn(matchR.get(v), seen)) { matchR.set(v, u); return true; }
    }
    return false;
  };
  for (let u = 0; u < adj.length; u++) if (!tryKuhn(u, new Set())) return false;
  // parity: when all 12 edges are fully known and each has exactly one
  // possible home, the permutation is forced and must be even
  const full = tokens.length === 12 && tokens.every((tok) => tok.a !== BLANK && tok.b !== BLANK);
  if (full && (goal.kind === 'painted' || adj.length === 12)) {
    const target = new Array(12);
    if (goal.kind === 'painted') {
      tokens.forEach((tok, i) => { target[tok.pos0] = adj[i][0]; });
    } else {
      // every position is required here, so adj row r is position r
      for (const [ti, r] of matchR) target[tokens[ti].pos0] = r;
    }
    const seen = new Array(12).fill(false);
    let parity = 0;
    for (let i = 0; i < 12; i++) {
      if (seen[i]) continue;
      let len = 0;
      for (let j = i; !seen[j]; j = target[j]) { seen[j] = true; len++; }
      parity ^= (len - 1) & 1;
    }
    if (parity) return false;
  }
  return true;
}

// ------------------------------------------------------------------ solver
class TimeUp extends Error {}

export function movesFor(faces) {
  const allowedFaces = faces && faces.length ? faces : [0, 1, 2, 3, 4, 5, 6, 7];
  const moves = [];
  for (const f of allowedFaces) moves.push(f * 2, f * 2 + 1);
  return moves;
}

// all canonical move prefixes of length len (no repeated face, opposite faces
// in one fixed order) — the units of work a worker pool shares out
export function prefixes(len, moves) {
  let out = [[]];
  for (let d = 0; d < len; d++) {
    const next = [];
    for (const p of out) {
      const lastFace = p.length ? p[p.length - 1] >> 1 : -1;
      for (const m of moves) {
        const f = m >> 1;
        if (f === lastFace) continue;
        if (C.OPPOSITE_FACE[f] === lastFace && f > lastFace) continue;
        next.push([...p, m]);
      }
    }
    out = next;
  }
  return out;
}

// Builds the tables for one problem and returns a searcher that can explore
// any subtree (a fixed move prefix) at a given depth bound.
export function buildSearch(start, goalSpec, {
  anyOrientation = false, faces = null, maxDepth = 30, onProgress = () => {},
} = {}) {
  start = Uint8Array.from(start);
  const goal = makeGoal(start, goalSpec, anyOrientation);
  const moves = movesFor(faces);

  if (goalHolds(start, goal) >= 0) return { solved: true, moves };

  onProgress({ phase: 'tables' });
  const corner = cornerComponent(start, goal, moves);
  const centers = CENTER_ORBITS.map((o) => centerComponent(o, start, goal, moves)).filter(Boolean);
  const edges = edgeComponents(start, goal, moves);

  // feasibility per ρ (orbits are independent, so per-orbit checks are exact,
  // except edge chunks, which get a global matching + parity check)
  const comps = [corner, ...centers, ...edges].filter(Boolean);
  // corner tables are numbered from this start state, so they're per solve;
  // triangle and edge tables are keyed by their goal and kept between solves
  const local = new Map();
  const pdbOf = (comp, rho) => {
    const key = comp.sig(rho);
    const store = comp.name === 'corners' ? local : PDB_STORE;
    if (!store.has(key)) {
      if (store === PDB_STORE && store.size > 40) store.clear();
      store.set(key, comp.k ? comp.pdbFor([rho]) : comp.pdbFor(rho));
    }
    return store.get(key);
  };
  const smallEnough = (comp) => !comp.k || comp.size <= 100000;
  let rhos = goal.rhos.filter((rho) => edgesFeasible(start, goal, rho));
  // per-orbit feasibility (also builds the per-ρ tables we will use)
  rhos = rhos.filter((rho) => comps.every((comp) => {
    if (!smallEnough(comp)) return true;
    const pdb = pdbOf(comp, rho);
    return pdb && pdb[comp.k ? rankPacked(comp.coord0, comp.k) : comp.coord0] !== 255;
  }));
  const restricted = moves.length < N_MOVES;
  if (!rhos.length) {
    return {
      error: 'impossible',
      message: restricted
        ? 'Not solvable using only the selected faces (or the painted stickers are impossible).'
        : 'These stickers can never all be solved — check for an impossible piece, a duplicate, too many of one colour, or (with every edge painted) two swapped edges.',
    };
  }
  goal.rhos = rhos;
  // big edge chunks: one table for all orientations together (admissible)
  const unionPDB = new Map();
  for (const comp of comps) {
    if (smallEnough(comp)) continue;
    onProgress({ phase: 'tables', detail: comp.name });
    const key = 'U' + rhos.map((r) => comp.sig(r)).join('/');
    if (!PDB_STORE.has(key)) {
      if (PDB_STORE.size > 40) PDB_STORE.clear();
      PDB_STORE.set(key, comp.pdbFor(rhos));
    }
    const pdb = PDB_STORE.get(key);
    if (!pdb || pdb[rankPacked(comp.coord0, comp.k)] === 255) {
      return {
        error: 'impossible',
        message: restricted ? 'Not solvable using only the selected faces.' : 'These edges can never all be solved.',
      };
    }
    unionPDB.set(comp, pdb);
  }

  // flatten for the search
  const nComp = comps.length;
  const perRho = comps.map((comp) => (unionPDB.has(comp) ? null : rhos.map((rho) => pdbOf(comp, rho))));
  const isEdge = comps.map((comp) => !!comp.k);
  const nr = rhos.length;
  const coordStack = new Float64Array((maxDepth + 2) * Math.max(1, nComp));
  comps.forEach((comp, i) => { coordStack[i] = comp.coord0; });
  const idx = (comp, c) => (comp.k ? rankPacked(c, comp.k) : c);

  const hOf = (base) => {
    let u = 0;
    for (let i = 0; i < nComp; i++) {
      if (!perRho[i]) {
        const v = unionPDB.get(comps[i])[idx(comps[i], coordStack[base + i])];
        if (v > u) u = v;
      }
    }
    let best = 255;
    for (let r = 0; r < nr; r++) {
      let h = 0;
      for (let i = 0; i < nComp; i++) {
        const tab = perRho[i];
        if (!tab) continue;
        const v = tab[r] ? tab[r][idx(comps[i], coordStack[base + i])] : 255;
        if (v > h) { h = v; if (h >= best) break; }
      }
      if (h < best) best = h;
    }
    return Math.max(u, best);
  };

  const path = new Int8Array(maxDepth + 1);
  let solutions = [], nodes = 0, deadline = 0, maxSolutions = Infinity, bound = 0, onNodes = null;

  const finalCheck = (len) => {
    let s = start;
    for (let i = 0; i < len; i++) s = C.applyMoveToState(s, path[i]);
    return goalHolds(s, goal) >= 0;
  };

  const stepInto = (base, m) => {
    const nbase = base + nComp;
    for (let i = 0; i < nComp; i++) {
      const comp = comps[i], c = coordStack[base + i];
      if (isEdge[i]) {
        const s2 = applyPacked(m, c);
        coordStack[nbase + i] = comp.canon ? comp.canon(s2) : s2;
      } else {
        coordStack[nbase + i] = comp.mt[c * N_MOVES + m];
      }
    }
  };

  const dfs = (g, lastFace) => {
    nodes++;
    if ((nodes & 0xffff) === 0) {
      if (deadline && performance.now() > deadline) throw new TimeUp();
      if (onNodes && (nodes & 0x3fffff) === 0) onNodes(nodes);
    }
    const base = g * nComp;
    const h = hOf(base);
    if (g + h > bound) return;
    if (g === bound) {
      if (h === 0 && finalCheck(g)) {
        solutions.push(Array.from(path.subarray(0, g)));
        if (solutions.length >= maxSolutions) throw new TimeUp();
      }
      return;
    }
    for (const m of moves) {
      const f = m >> 1;
      if (f === lastFace) continue;
      if (C.OPPOSITE_FACE[f] === lastFace && f > lastFace) continue;
      stepInto(base, m);
      path[g] = m;
      dfs(g + 1, f);
    }
  };

  // search the subtree under `prefix` for solutions of exactly `depth` moves
  const runTask = (depth, prefix, opts = {}) => {
    solutions = [];
    nodes = 0;
    bound = depth;
    deadline = opts.deadline || 0;
    maxSolutions = opts.maxSolutions || Infinity;
    onNodes = opts.onNodes || null;
    let timedOut = false;
    try {
      let g = 0;
      for (const m of prefix) {
        if (g + hOf(g * nComp) > depth) return { solutions, nodes, timedOut };
        stepInto(g * nComp, m);
        path[g++] = m;
      }
      dfs(g, prefix.length ? prefix[prefix.length - 1] >> 1 : -1);
    } catch (e) {
      if (!(e instanceof TimeUp)) throw e;
      timedOut = true;
    }
    return { solutions, nodes, timedOut };
  };

  return {
    moves, runTask, h0: hOf(0), maxDepth,
    tables: comps.map((c) => `${c.name} ${c.size.toLocaleString('en-US')}`),
  };
}

// single-threaded convenience wrapper (tests, small problems)
export function solveOptimal(start, goalSpec, opts = {}) {
  const t0 = performance.now();
  const S = buildSearch(start, goalSpec, opts);
  if (S.error) return S;
  if (S.solved) return { solutions: [[]], depth: 0, nodes: 0, ms: 0, complete: true };
  const { maxSolutions = 12, extraMs = 1500 } = opts;
  let nodes = 0;
  for (let depth = Math.max(1, S.h0); depth <= S.maxDepth; depth++) {
    if (opts.onProgress) opts.onProgress({ phase: 'search', depth, nodes });
    const first = S.runTask(depth, [], { maxSolutions: 1 });
    nodes += first.nodes;
    if (!first.solutions.length) continue;
    // depth is optimal; gather alternatives for a little longer
    const all = S.runTask(depth, [], { maxSolutions, deadline: performance.now() + extraMs });
    nodes += all.nodes;
    return {
      solutions: all.solutions.length ? all.solutions : first.solutions, depth, nodes,
      ms: performance.now() - t0, complete: !all.timedOut, tables: S.tables,
    };
  }
  return { solutions: [], depth: null, nodes, ms: performance.now() - t0, complete: false, tables: S.tables };
}
