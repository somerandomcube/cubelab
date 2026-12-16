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

/** One decrypted packet → { type, … } or null if it isn't one (wrong address, damaged packet). */
export function parsePacket(b) {
  if (!b || b.length < 16) return null;
  const type = b[0], len = b[1];
  if (type === 0x01) {
    const moves = [];
    for (let o = 0; o + 9 <= b.length && b[o] === 0x01; o += 9) {   // quick turns can share one packet
      const face = [2, 32, 8, 1, 16, 4].indexOf(b[o + 8] & 0x3f), dir = b[o + 8] >> 6;
      if (face < 0 || dir > 1) break;
      moves.push({ serial: b[o + 6] | (b[o + 7] << 8), tc: (b[o + 2] | (b[o + 3] << 8) | (b[o + 4] << 16) | (b[o + 5] << 24)) >>> 0, m: 'URFDLB'[face] + (dir ? "'" : '') });
    }
    return moves.length ? { type: 'moves', moves } : null;
  }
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
    return { type: 'state', serial: b[2] | (b[3] << 8), state: cubiesToState(cp, co, ep, eo) };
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
const M16 = 0xffff;
/** a − b for wrapping 16-bit serials, signed */
const dist = (a, b) => { const d = (a - b) & M16; return d > 0x7fff ? d - 0x10000 : d; };

/**
 * Puts moves in serial order with none missing. Bluetooth can drop a packet; the serial then jumps, and
 * the missing moves are asked for from the cube's own history (they come back without a time: tc null).
 * Every full-state packet with the serial we have reached is compared with the state our moves give, so
 * a wrong log can't go unnoticed (`mismatches`).
 */
export class MoveLog {
  constructor() { this.last = null; this.state = null; this.wait = new Map(); this.known = null; this.recovered = 0; this.mismatches = 0; this.checks = 0; this.tLast = -Infinity; }

  _release(t) {
    const out = [];
    for (;;) {
      const s = (this.last + 1) & M16, mv = this.wait.get(s);
      if (!mv) break;
      this.wait.delete(s); this.last = s;
      this.state = C.applyAlg(this.state, mv.m);
      if (mv.tc === null) this.recovered++;
      out.push({ ...mv, serial: s, state: this.state });
    }
    if (out.length) this.tLast = t;
    this._check();
    return out;
  }
  _check() {
    if (!this.known || dist(this.known.serial, this.last) > 0) return;
    if (this.known.serial === this.last) { this.checks++; if (!C.equal(this.known.state, this.state)) { this.mismatches++; this.state = this.known.state; } }
    this.known = null;
  }
  /** The history request that would fill the oldest gap, or null. */
  _want() {
    if (this.last === null) return null;
    let head = null;
    for (const s of this.wait.keys()) if (head === null || dist(s, head) < 0) head = s;
    if (head === null && this.known && dist(this.known.serial, this.last) > 0) head = (this.known.serial + 1) & M16;
    return head === null ? null : { serial: head & 0xff, count: dist(head, this.last) };
  }

  /** @returns { moves: released in order, want: history request or null } */
  push(p, t) {
    if (p.type === 'state') {
      if (this.last === null) { this.last = p.serial; this.state = p.state; return { moves: [], want: null }; }
      this.known = { serial: p.serial, state: p.state };
      this._check();
      // the cube is ahead of us and has been quiet: its last move packet was lost
      return { moves: [], want: this.known && t - this.tLast > 500 ? this._want() : null };
    }
    if (this.last === null) return { moves: [], want: null };   // before the first state we can't place a move
    if (p.type === 'moves') {
      for (const m of p.moves) if (dist(m.serial, this.last) > 0) this.wait.set(m.serial, { m: m.m, tc: m.tc, tl: t });
    } else if (p.type === 'history') {
      const want = this._want();
      if (!want) return { moves: [], want: null };
      for (const h of p.moves) {
        const d = (h.serial8 - (this.last & 0xff)) & 0xff;        // how far past the last released move
        const s = (this.last + d) & M16;
        if (d > 0 && d < want.count && !this.wait.has(s)) this.wait.set(s, { m: h.m, tc: null, tl: null });
      }
    } else return { moves: [], want: null };
    const moves = this._release(t);
    return { moves, want: p.type === 'moves' || moves.length ? this._want() : null };
  }
}
