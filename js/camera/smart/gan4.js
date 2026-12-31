// GAN "gen4" smart cubes (GAN i4, GAN 16 ui …): packet decoding and an ordered, gap-free move log.
// Pure logic, no Bluetooth here (see ble.js), so it is tested against real captured packets.
//
// Protocol facts (encryption scheme, keys, packet layout) come from the MIT-licensed
// smartcube-web-bluetooth, © Pau Oliva and © Andy Fedotov (github.com/poliva/smartcube-web-bluetooth).
//
// What the cube does NOT report: whole-cube rotations and slices. An M arrives as two outer turns
// (L' and R), and every turn is named by its centre colour, whatever way the cube is held.

import * as C from '../cube/cube.js';

export const SERVICE = '00000010-0000-fff7-fff6-fff5fff4fff0';
export const CHR_COMMAND = '0000fff5-0000-1000-8000-00805f9b34fb';
export const CHR_STATE = '0000fff6-0000-1000-8000-00805f9b34fb';

const KEY = [0x01, 0x02, 0x42, 0x28, 0x31, 0x91, 0x16, 0x07, 0x20, 0x05, 0x18, 0x54, 0x42, 0x11, 0x12, 0x53];
const IV = [0x11, 0x03, 0x32, 0x28, 0x21, 0x01, 0x76, 0x27, 0x20, 0x95, 0x78, 0x14, 0x32, 0x12, 0x02, 0x43];

// ---------- AES-128, one block (WebCrypto can't do unpadded CBC blocks) ----------
const SBOX = new Uint8Array(256), INV = new Uint8Array(256);
const xt = (a) => ((a << 1) ^ (a & 0x80 ? 0x11b : 0)) & 0xff;
const mul = (a, b) => { let r = 0; for (; b; b >>= 1, a = xt(a)) if (b & 1) r ^= a; return r; };
{
  let p = 1, q = 1;
  do {
    p = p ^ xt(p);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
    const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    SBOX[p] = (x ^ 0x63) & 0xff;
  } while (p !== 1);
  SBOX[0] = 0x63;
  for (let i = 0; i < 256; i++) INV[SBOX[i]] = i;
}
function expandKey(key) {
  const w = new Uint8Array(176); w.set(key);
  for (let i = 16, rc = 1; i < 176; i += 4) {
    let t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 16 === 0) { t = [SBOX[t[1]] ^ rc, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]; rc = xt(rc); }
    for (let k = 0; k < 4; k++) w[i + k] = w[i - 16 + k] ^ t[k];
  }
  return w;
}
const addKey = (s, w, r) => { for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i]; };
function mix(s, a, b, c, d) {
  for (let i = 0; i < 16; i += 4) {
    const v = [s[i], s[i + 1], s[i + 2], s[i + 3]];
    for (let k = 0; k < 4; k++) s[i + k] = mul(v[k], a) ^ mul(v[(k + 1) % 4], b) ^ mul(v[(k + 2) % 4], c) ^ mul(v[(k + 3) % 4], d);
  }
}
export function aesEncryptBlock(w, block) {
  let s = Uint8Array.from(block); addKey(s, w, 0);
  for (let r = 1; r <= 10; r++) {
    s = s.map((_, i) => SBOX[s[(i + 4 * (i % 4)) % 16]]);
    if (r < 10) mix(s, 2, 3, 1, 1);
    addKey(s, w, r);
  }
  return s;
}
export function aesDecryptBlock(w, block) {
  let s = Uint8Array.from(block); addKey(s, w, 10);
  for (let r = 9; r >= 0; r--) {
    s = s.map((_, i) => INV[s[(i + 16 - 4 * (i % 4)) % 16]]);
    addKey(s, w, r);
    if (r > 0) mix(s, 14, 11, 13, 9);
  }
  return s;
}
export const aesKey = expandKey;

// ---------- the cube's packet encryption: key and IV salted with the Bluetooth address ----------
/** "0C:3D:5E:BD:A2:6E" → normalised, or null. */
export function cleanMac(text) {
  const p = String(text || '').trim().split(/[:\-\s]+/).filter(Boolean);
  const hex = p.length === 1 && /^[0-9a-f]{12}$/i.test(p[0]) ? p[0].match(/../g) : p;
  return hex.length === 6 && hex.every((x) => /^[0-9a-f]{1,2}$/i.test(x)) ? hex.map((x) => x.toUpperCase().padStart(2, '0')).join(':') : null;
}
/** The name carries the last two bytes of the address (GANi4_A26E ↔ …:A2:6E): true / false, or null if it has none. */
export function macFitsName(mac, name) {
  const m = /_([0-9A-F]{4})$/i.exec(name || '');
  return m ? mac.replace(/:/g, '').slice(-4).toUpperCase() === m[1].toUpperCase() : null;
}
export class GanCrypt {
  constructor(mac) {
    const salt = mac.split(':').map((x) => parseInt(x, 16)).reverse();
    const key = KEY.slice(), iv = IV.slice();
    for (let i = 0; i < 6; i++) { key[i] = (KEY[i] + salt[i]) % 0xff; iv[i] = (IV[i] + salt[i]) % 0xff; }
    this.w = expandKey(key); this.iv = iv;
  }
  _dec(b, o) { const p = aesDecryptBlock(this.w, b.subarray(o, o + 16)); for (let i = 0; i < 16; i++) b[o + i] = p[i] ^ this.iv[i]; }
  _enc(b, o) { const x = b.slice(o, o + 16); for (let i = 0; i < 16; i++) x[i] ^= this.iv[i]; b.set(aesEncryptBlock(this.w, x), o); }
  // two overlapping blocks: the first 16 bytes and the last 16
  decrypt(data) { const b = Uint8Array.from(data); if (b.length > 16) this._dec(b, b.length - 16); this._dec(b, 0); return b; }
  encrypt(data) { const b = Uint8Array.from(data); this._enc(b, 0); if (b.length > 16) this._enc(b, b.length - 16); return b; }
}

// ---------- the address, worked out ----------
// Browsers hide a cube's address and its packets can't be read without it. But the name holds its last two bytes, the first three
// belong to the maker of the Bluetooth chip (every gen4 cube seen so far: Nanjing Qinheng), and each packet ends in a checksum.
// That leaves 21 × 256 addresses to try, a tenth of a second. The list: maclookup.app, 31 Dec 2026; the three seen in GAN cubes first.
const CHIP_MAKER = '9C7F64 0C3D5E 546C50 DC045A C817F5 E466E5 DC3262 3CAB72 701988 E04E7A 5C5310 5414A7 50547B D00C5E 50F8AD F40393 18F055 10A71A 2C37FB F4DE4D F807AF'.split(' ');
/** CRC-16/CCITT over all but the last two bytes, which hold it (low byte first) */
export function crc16(b) {
  let c = 0xffff;
  for (let i = 0; i < b.length - 2; i++) { c ^= b[i] << 8; for (let k = 0; k < 8; k++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; }
  return c;
}
export const crcFits = (b) => crc16(b) === (b[b.length - 2] | (b[b.length - 1] << 8));
/** The address of the cube called name, from two or more of its raw packets, or null. */
export function findMac(name, packets) {
  const end = /_([0-9A-F]{4})$/i.exec(name || ''), [first, ...rest] = packets.filter((p) => p.length >= 18);
  if (!end || !rest.length) return null;
  const opens = (g, p) => crcFits(g.decrypt(p));
  for (const maker of CHIP_MAKER) for (let x = 0; x < 256; x++) {
    const mac = cleanMac(maker + x.toString(16).padStart(2, '0') + end[1]), g = new GanCrypt(mac);
    // one chance hit in 65,536 on the first packet; most of the others have to agree (a packet can arrive damaged)
    if (opens(g, first) && rest.filter((p) => opens(g, p)).length * 2 > rest.length) return mac;
  }
  return null;
}

// ---------- packets ----------
const cmd = (...bytes) => { const m = new Uint8Array(20); m.set(bytes); return m; };
export const COMMANDS = {
  facelets: () => cmd(0xdd, 0x04, 0x00, 0xed),
  hardware: () => cmd(0xdf, 0x03),
  battery: () => cmd(0xdd, 0x04, 0x00, 0xef),
  /** tells the cube it is solved right now (its own counter of the state, nothing else) */
  reset: () => cmd(0xd2, 0x0d, 0x05, 0x39, 0x77, 0x00, 0x00, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab),
  /** past moves: the cube answers from an odd serial with an even count, and spoofs anything before serial 0 */
  history: (serial, count) => {
    const s = (serial % 2 === 0 ? serial - 1 : serial) & 0xff;
    return cmd(0xd1, 0x04, s, 0, Math.min(count + (count % 2), s + 1), 0);
  },
};

const bitsAt = (b, off, n) => { let v = 0; for (let i = off; i < off + n; i++) v = v * 2 + ((b[i >> 3] >> (7 - (i & 7))) & 1); return v; };
const sum = (a) => a.reduce((x, y) => x + y, 0);

// cubies → our 54-facelet state (same facelet numbering as cube.js)
const CORNERS = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGES = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
export function cubiesToState(cp, co, ep, eo) {
  const s = C.solved(), f = (i) => (i / 9) | 0;
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) s[CORNERS[i][(k + co[i]) % 3]] = f(CORNERS[cp[i]][k]);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) s[EDGES[i][(k + eo[i]) % 2]] = f(EDGES[ep[i]][k]);
  return s;
}

/** Turns in a packet, from byte o on. Quick turns share one packet, and the cube adds a short "solved now"
 *  event (0x02) behind, or in front of, the turn that belongs to it. */
function turnsIn(b, o) {
  const moves = []; let solved = null, early = false;
  for (; o + 2 < b.length - 2; o += 2 + b[o + 1]) {   // the last two bytes are a checksum
    if (b[o] === 0x02 && b[o + 1] === 4) { if (moves.length) solved = moves[moves.length - 1].serial; else early = true; continue; }
    if (b[o] !== 0x01 || b[o + 1] !== 7 || o + 9 > b.length) break;
    const face = [2, 32, 8, 1, 16, 4].indexOf(b[o + 8] & 0x3f), dir = b[o + 8] >> 6, serial = b[o + 6];   // (the next byte is always 0)
    if (early) { solved = (serial - 1) & M8; early = false; }
    if (face < 0 || dir > 1) continue;                 // unreadable: its number goes missing, so it is asked for again
    moves.push({ serial, tc: (b[o + 2] | (b[o + 3] << 8) | (b[o + 4] << 16) | (b[o + 5] << 24)) >>> 0, m: 'URFDLB'[face] + (dir ? "'" : '') });
  }
  return moves.length || early ? { type: 'moves', moves, solved, early } : null;
}

/** One decrypted packet → { type, … } or null if it isn't one (wrong address, damaged packet). */
export function parsePacket(b) {
  if (!b || b.length < 16) return null;
  const type = b[0], len = b[1];
  if (type === 0x01 || type === 0x02) return turnsIn(b, 0);
  if (type === 0xd1) {
    const start = b[2], moves = [];
    for (let i = 0; i < (len - 1) * 2 && 3 + (i >> 1) < b.length && i <= start; i++) {
      const v = bitsAt(b, 24 + 4 * i, 4), face = [1, 5, 3, 0, 4, 2].indexOf(v >> 1);
      if (face >= 0) moves.push({ serial8: start - i, m: 'URFDLB'[face] + (v & 1 ? "'" : '') });
    }
    return { type: 'history', moves };
  }
  if (type === 0xed) {
    const cp = [], co = [], ep = [], eo = [];
    for (let i = 0; i < 7; i++) { cp.push(bitsAt(b, 32 + i * 3, 3)); co.push(bitsAt(b, 53 + i * 2, 2)); }
    cp.push(28 - sum(cp)); co.push((3 - (sum(co) % 3)) % 3);
    for (let i = 0; i < 11; i++) { ep.push(bitsAt(b, 69 + i * 4, 4)); eo.push(bitsAt(b, 113 + i, 1)); }
    ep.push(66 - sum(ep)); eo.push(sum(eo) % 2);
    const perm = (a, n) => a.length === n && new Set(a).size === n && a.every((x) => x >= 0 && x < n);
    if (!perm(cp, 8) || !perm(ep, 12) || co.some((x) => x > 2)) return null;
    return { type: 'state', serial: b[2], state: cubiesToState(cp, co, ep, eo) };
  }
  if (type === 0xec) {
    const q = (o) => { const v = (b[o] << 8) | b[o + 1]; return (v & 0x8000 ? -1 : 1) * (v & 0x7fff) / 0x7fff; };
    return { type: 'gyro', q: [q(2), q(4), q(6), q(8)] };   // w x y z
  }
  if (type === 0xef) return { type: 'battery', level: Math.min(100, b[1 + len] ?? 0) };
  if (type === 0xfc) return { type: 'name', name: String.fromCharCode(...b.slice(3, 2 + len)) };
  if (type >= 0xf5) return { type: 'info' };   // versions, dates, and (0xff) the cube's own address
  if (type === 0xea) return { type: 'bye' };
  return null;
}

// ---------- ordered move log ----------
// The cube numbers its turns 0 to 255 and then starts again at 0 (a real i4, seen 2026-12-20: 1478 turns, the high byte never
// used). Read as a 16-bit number, every 256th turn looked 255 turns old and was thrown away, and with it the solve's recording.
const M8 = 0xff;
/** a − b for wrapping serials, signed */
const dist = (a, b) => { const d = (a - b) & M8; return d > 0x7f ? d - 0x100 : d; };
const QUARTERS = [...'URFDLB'].flatMap((f) => [[f, f, 1], [f + "'", f, -1]]);

/** n quarter turns that lead from state a to state b (n up to 6), or null. Searched from both ends. */
export function bridge(a, b, n) {
  if (n < 1 || n > 6) return null;
  const grow = (from, steps, back) => {
    let layer = new Map([[C.stateKey(from), { s: from, path: [] }]]);
    for (let i = 0; i < steps; i++) {
      const next = new Map();
      for (const { s, path } of layer.values()) for (const [m, f, d] of QUARTERS) {
        const x = C.apply(s, f, back ? -d : d), k = C.stateKey(x);
        if (!next.has(k)) next.set(k, { s: x, path: back ? [m, ...path] : [...path, m] });
      }
      layer = next;
    }
    return layer;
  };
  const front = grow(a, Math.ceil(n / 2), false), rear = grow(b, n >> 1, true);
  for (const [k, x] of front) { const y = rear.get(k); if (y) return [...x.path, ...y.path]; }
  return null;
}

const ASK_AGAIN = 300;    // ms to wait for an answer before asking again
// how often to ask before taking the cube's own state as it is: longer once it has answered, hardly at all when it never did
const TRIES = { yes: 10, unknown: 6, no: 1 };
const QUIET = 350;        // ms after the last turn: check that it really was the last

/**
 * Puts moves in serial order with none missing. Bluetooth can drop a packet; the serial then jumps, and
 * the missing moves are asked for from the cube's own history (they come back without a time: tc null,
 * te = estimated). A lost packet at the very end leaves no jump, so after a pause the cube is asked
 * where it is. If the history never comes, the turns are worked out from the cube's own state, or that state
 * is simply taken over: whatever happens, we agree with the cube again within about two seconds.
 * Every full-state packet with the serial we have reached is compared with the state our moves give, so
 * a wrong log can't go unnoticed (`mismatches`).
 */
export class MoveLog {
  constructor() {
    this.last = null; this.state = null; this.wait = new Map(); this.known = null; this.tLast = -Infinity;
    this.recovered = 0; this.worked = 0; this.jumps = 0; this.mismatches = 0; this.checks = 0;
    this.answers = 'unknown'; this.silent = 0; this.asked = -Infinity; this.tries = 0; this.sure = true; this.doubt = false; this.behind = 0; this.tc = null; this.pace = [];
  }

  _release(t) {
    const out = [];
    for (;;) {
      const s = (this.last + 1) & M8, mv = this.wait.get(s);
      if (!mv) break;
      this.wait.delete(s); this.last = s;
      this.state = C.applyAlg(this.state, mv.m);
      if (mv.tc === null) this.recovered++;
      out.push({ ...mv, serial: s, state: this.state });
    }
    if (out.length) { this.tLast = t; this.tries = 0; this.asked = -Infinity; this.sure = false; this._times(out); }
    this._check();
    return out;
  }
  /** Turns that came back without a time: spread evenly between their neighbours, or at your own pace after the last one. */
  _times(out) {
    for (let i = 0; i < out.length; i++) {
      if (out[i].tc !== null) { if (this.tc !== null) { this.pace.push(out[i].tc - this.tc); if (this.pace.length > 8) this.pace.shift(); } this.tc = out[i].tc; continue; }
      let j = i; while (j < out.length && out[j].tc === null) j++;
      if (this.tc === null) { i = j - 1; continue; }
      const usual = this.pace.length ? this.pace.slice().sort((a, b) => a - b)[this.pace.length >> 1] : 150;
      const step = j < out.length ? Math.max(0, out[j].tc - this.tc) / (j - i + 1) : Math.min(400, Math.max(40, usual));
      for (let k = i; k < j; k++) out[k].te = Math.round(this.tc + step * (k - i + 1));
      this.tc = out[j - 1].te; i = j - 1;
    }
  }
  _check() {
    if (!this.known || dist(this.known.serial, this.last) > 0) return;
    if (this.known.serial === this.last) { this.checks++; this.sure = true; this.doubt = false; if (!C.equal(this.known.state, this.state)) { this.mismatches++; this.state = this.known.state; } }
    this.known = null;
  }
  /** The history request that would fill the oldest gap, or null. */
  _want() {
    if (this.last === null) return null;
    let head = null;
    for (const s of this.wait.keys()) if (head === null || dist(s, head) < 0) head = s;
    if (head === null && this.known && dist(this.known.serial, this.last) > 0) head = (this.known.serial + 1) & M8;
    return head === null ? null : { serial: head & 0xff, count: dist(head, this.last) };
  }

  /** @returns { moves: released in order, want: what is missing now (a history request) or null } */
  push(p, t) {
    if (p.type === 'state') {
      const d = this.last === null ? null : dist(p.serial, this.last);
      this.behind = d < 0 ? this.behind + 1 : 0;
      // twice in a row an older number, and no turn in between: the cube started counting again
      if (d === null || (this.behind > 1 && t - this.tLast > 700)) { this.last = p.serial; this.state = p.state; this.wait.clear(); this.known = null; this.behind = 0; this.sure = true; this.tc = null; return { moves: [], want: null }; }
      if (d >= 0) this.known = { serial: p.serial, state: p.state, t };
      this._check();
      return { moves: [], want: this._want() };
    }
    if (this.last === null) return { moves: [], want: null };   // before the first state we can't place a move
    if (p.type === 'moves') {
      for (const m of p.moves) if (dist(m.serial, this.last) > 0) this.wait.set(m.serial, { m: m.m, tc: m.tc, tl: t });
    } else if (p.type === 'history') {
      if (p.moves.length) { this.answers = 'yes'; this.silent = 0; }
      const want = this._want();
      if (!want) return { moves: [], want: null };
      for (const h of p.moves) {
        const d = (h.serial8 - (this.last & 0xff)) & 0xff;        // how far past the last released move
        const s = (this.last + d) & M8;
        if (d > 0 && d < want.count && !this.wait.has(s)) { this.wait.set(s, { m: h.m, tc: null, tl: null }); this.asked = -Infinity; }
      }
    } else return { moves: [], want: null };
    const moves = this._release(t);
    // the cube says this turn solved it, and we don't agree
    if (p.early || (p.solved != null && p.solved === this.last && !C.isSolved(this.state))) this.doubt = true;
    return { moves, want: this._want() };
  }

  /** What to ask the cube for now: { history: { serial, count } }, { state: true } or null. Call it after every packet and a few times a second. */
  due(t) {
    if (this.last === null || t - this.asked < ASK_AGAIN) return null;
    const want = this._want(), ask = (what) => { this.asked = t; this.tries++; return what; };
    if (want) {
      if (!this.wait.size && t - this.known.t < 80) return null;     // the turn itself may be right behind its state
      if (this.tries < TRIES[this.answers]) { if (++this.silent > TRIES.unknown && this.answers === 'unknown') this.answers = 'no'; return ask({ history: want }); }
      return this.known && dist(this.known.serial, this.last) > 0 ? null : ask({ state: true });
    }
    if ((this.doubt || (!this.sure && t - this.tLast > QUIET)) && this.tries < 2) return ask({ state: true });
    return null;
  }

  /** The history doesn't come: work the turns out from the cube's own state, or in the end just take that state.
   *  @returns { moves, jumped: turns we will never know } or null */
  giveUp(t) {
    const n = this.known ? dist(this.known.serial, this.last) : 0, limit = TRIES[this.answers];
    if (n <= 0 || this.tries < Math.min(3, limit) || t - this.asked < ASK_AGAIN) return null;
    // one gap, then turns we do have: which turns fill it?
    let gap = 0; while (gap < n && !this.wait.has((this.last + 1 + gap) & M8)) gap++;
    let end = this.known.state, whole = true;
    for (let k = n; k > gap; k--) { const w = this.wait.get((this.last + k) & M8); if (!w) { whole = false; break; } end = C.apply(end, w.m[0], w.m.length > 1 ? 1 : -1); }
    const key = `${this.last} ${n} ${gap}`, found = whole && this.failed !== key && bridge(this.state, end, gap);
    if (whole && !found) this.failed = key;
    if (!found && this.tries < limit) return null;
    if (found) { found.forEach((m, i) => this.wait.set((this.last + 1 + i) & M8, { m, tc: null, tl: null })); this.worked += found.length; return { moves: this._release(t), jumped: 0 }; }
    for (const s of this.wait.keys()) if (dist(s, this.known.serial) <= 0) this.wait.delete(s);
    this.last = this.known.serial; this.state = this.known.state; this.known = null; this.jumps++; this.tries = 0; this.asked = -Infinity; this.sure = true; this.doubt = false; this.tc = null; this.tLast = t;
    return { moves: this._release(t), jumped: n };
  }
}
