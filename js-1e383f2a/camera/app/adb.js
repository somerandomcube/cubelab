// The small part of Android's debugging protocol (ADB) that "Phone over USB" needs, over WebUSB:
// connect, let the phone check our key, copy a file to it, run a program, read its video socket.
// Runs in phoneworker.js. Needs a Chromium browser, USB debugging switched on, and no other program
// (adb, Iriun) holding the phone's debugging connection: only one can.
// Protocol: https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/protocol.txt

const CNXN = 0x4e584e43, AUTH = 0x48545541, OPEN = 0x4e45504f, OKAY = 0x59414b4f, CLSE = 0x45534c43, WRTE = 0x45545257;
const VERSION = 0x01000001, MAX_DATA = 1 << 20;
const enc = new TextEncoder(), dec = new TextDecoder();
export const ADB_FILTER = { classCode: 0xff, subclassCode: 0x42, protocolCode: 1 };

/** A problem the user can act on; .code is for the page, the text is shown as it is. */
export class PhoneError extends Error {
  constructor(code, message) { super(message); this.name = 'PhoneError'; this.code = code; }
}

const isAdb = (a) => a.interfaceClass === ADB_FILTER.classCode && a.interfaceSubclass === ADB_FILTER.subclassCode && a.interfaceProtocol === ADB_FILTER.protocolCode;

/** { config, iface, alt, in, out, packet } of the phone's debugging interface, or null. */
export function adbInterface(device) {
  for (const c of device.configurations) {
    for (const i of c.interfaces) {
      for (const a of i.alternates) {
        if (!isAdb(a)) continue;
        const [rx, tx] = ['in', 'out'].map((d) => a.endpoints.find((e) => e.direction === d && e.type === 'bulk'));
        if (rx && tx) return { config: c.configurationValue, iface: i.interfaceNumber, alt: a.alternateSetting, in: rx.endpointNumber, out: tx.endpointNumber, packet: tx.packetSize };
      }
    }
  }
  return null;
}

// ---------- the key the phone is asked to trust ----------
// Kept in this browser's IndexedDB, on its own (not in localStorage, so no backup or export of CubeLab's
// data can carry it). It only works together with the browser's own permission for this USB device.

const toBig = (b64) => { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/')); let h = ''; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(2, '0'); return BigInt('0x' + h); };
const toBytes = (x, n) => { const h = x.toString(16).padStart(2 * n, '0'); return Uint8Array.from({ length: n }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16)); };
function modpow(b, e, m) {
  let r = 1n; b %= m;
  for (; e > 0n; e >>= 1n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; }
  return r;
}

/** RSA signature of the phone's 20-byte token, which stands in for a SHA-1 digest (WebCrypto would hash it once more). */
export function signToken(jwk, token) {
  const asn1 = [0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14];
  const m = new Uint8Array(256).fill(0xff); m[0] = 0; m[1] = 1; m[256 - 36] = 0; m.set(asn1, 256 - 35); m.set(token, 236);
  const x = BigInt('0x' + [...m].map((v) => v.toString(16).padStart(2, '0')).join(''));
  const [p, q, dp, dq, qi] = ['p', 'q', 'dp', 'dq', 'qi'].map((k) => toBig(jwk[k]));
  const a = modpow(x, dp, p), b = modpow(x, dq, q);
  return toBytes(b + q * ((((a - b) * qi) % p + p) % p), 256);
}

/** Android's own format for an RSA public key, as base64 + a name. */
export function publicKeyText(jwk) {
  const n = toBig(jwk.n), R = 1n << 32n, out = new Uint8Array(524), v = new DataView(out.buffer);
  let inv = 1n; const n0 = n % R; for (let i = 0; i < 5; i++) inv = (inv * (2n - ((n0 * inv) % R)) % R + R) % R;   // 1/n0 mod 2^32 (Newton)
  v.setUint32(0, 64, true); v.setUint32(4, Number((R - inv) % R), true);
  out.set(toBytes(n, 256).reverse(), 8); out.set(toBytes((1n << 4096n) % n, 256).reverse(), 264);
  v.setUint32(520, 65537, true);
  return btoa(String.fromCharCode(...out)) + ' CubeLab';
}

const idb = (mode, fn) => new Promise((resolve, reject) => {
  const o = indexedDB.open('cubelab-phone', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('keys');
  o.onerror = () => reject(o.error);
  o.onsuccess = () => { const t = o.result.transaction('keys', mode), r = fn(t.objectStore('keys')); t.oncomplete = () => { o.result.close(); resolve(r.result); }; t.onerror = () => reject(t.error); };
});
async function loadKey() {
  let jwk = await idb('readonly', (s) => s.get('adb')).catch(() => null);
  if (!jwk) {
    const k = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' }, true, ['sign', 'verify']);
    jwk = await crypto.subtle.exportKey('jwk', k.privateKey);
    await idb('readwrite', (s) => s.put(jwk, 'adb')).catch(() => { /* private window: the phone will ask again next time */ });
  }
  return jwk;
}

// ---------- connection ----------

class Stream {
  constructor(adb, id) { Object.assign(this, { adb, id, remote: 0, chunks: [], wake: null, closed: false, acked: null }); this.opened = new Promise((ok, no) => { this.ok = ok; this.no = no; }); }
  /** Next bytes, or null once the phone closed the stream. */
  async read() {
    while (!this.chunks.length) { if (this.closed) return null; await new Promise((r) => { this.wake = r; }); }
    return this.chunks.shift();
  }
  async write(data) {
    for (let i = 0; i < data.length; i += this.adb.maxData) {
      if (this.closed) throw new PhoneError('closed', 'The phone closed the connection.');
      const ack = new Promise((r) => { this.acked = r; });
      await this.adb._send(WRTE, this.id, this.remote, data.subarray(i, i + this.adb.maxData));
      await ack;   // one piece at a time: the phone says when it wants more
    }
  }
  close() { if (!this.closed) { this._end(); this.adb._send(CLSE, this.id, this.remote).catch(() => { /* gone */ }); } }
  _end() { this.closed = true; this.adb.streams.delete(this.id); if (this.wake) this.wake(); if (this.acked) this.acked(); this.no(new PhoneError('refused', 'refused')); }
}

export class Adb {
  /** onAsk(): the phone is now showing "Allow USB debugging?". */
  constructor(device, { onAsk } = {}) {
    Object.assign(this, { device, onAsk, streams: new Map(), nextId: 1, queue: Promise.resolve(), maxData: 4096, closed: false, banner: '' });
    this.opened = false;
  }

  async connect({ timeout = 8000, askTimeout = 90000 } = {}) {
    const d = this.device, i = this.i = adbInterface(d);
    if (!i) throw new PhoneError('no-debugging', 'This device doesn’t offer USB debugging. Switch it on: Settings → Developer options → USB debugging.');
    try {
      if (!d.opened) await d.open();
      if (!d.configuration || d.configuration.configurationValue !== i.config) await d.selectConfiguration(i.config);
      await d.claimInterface(i.iface);
      if (i.alt) await d.selectAlternateInterface(i.iface, i.alt);
    } catch (e) {
      await d.close().catch(() => { /* not open */ });
      throw new PhoneError('in-use', `Another program on this PC is using the phone’s USB debugging. Close Iriun and anything that uses adb, or unplug the cable and plug it in again, then try once more. (${e.message})`);
    }
    this.key = await loadKey();
    const up = new Promise((ok, no) => { this.up = ok; this.down = no; });
    let timer = setTimeout(() => this.down(new PhoneError('silent', 'The phone didn’t answer. Unplug the cable, plug it in again and retry.')), timeout);
    this.asked = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.down(new PhoneError('unauthorized', 'The phone is still waiting for “Allow USB debugging?” Unlock it, tick “Always allow from this computer”, press Allow, then start the camera again.')), askTimeout);
      if (this.onAsk) this.onAsk();
    };
    this._readLoop();
    try {
      // (a page that was closed in the middle may have left half a message behind: everything up to the
      // phone's answer is skipped, and this message makes it drop what the old page had open)
      await this._send(CNXN, VERSION, MAX_DATA, enc.encode('host::features=shell_v2\0'));
      await up;
    } catch (e) { await this.close(); throw e; } finally { clearTimeout(timer); }
    return this;
  }

  _send(cmd, a0, a1, data = new Uint8Array(0)) {
    const h = new DataView(new ArrayBuffer(24));
    let sum = 0; if (cmd === CNXN || cmd === AUTH) for (const b of data) sum += b;   // (not needed after the greeting)
    [cmd, a0, a1, data.length, sum, (cmd ^ 0xffffffff) >>> 0].forEach((v, k) => h.setUint32(4 * k, v, true));
    const job = async () => {
      if (this.closed) throw new PhoneError('closed', 'The connection to the phone is closed.');
      await this._out(h.buffer);
      if (data.length) {
        await this._out(data);
        if (data.length % this.i.packet === 0) await this._out(new Uint8Array(0));   // "that was all"
      }
    };
    const p = this.queue.then(job);
    this.queue = p.catch(() => { /* the caller hears of it */ });
    return p;
  }
  async _out(bytes) {
    const r = await this.device.transferOut(this.i.out, bytes);
    if (r.status !== 'ok') throw new PhoneError('usb', `USB write: ${r.status}`);
  }

  async _readLoop() {
    const { device: d, i } = this;
    try {
      for (;;) {
        // a header is always shorter than a USB packet, so it ends this read by itself; leftovers of an
        // earlier connection are longer, or don't check out
        const r = await d.transferIn(i.in, 16384);
        if (r.status !== 'ok') { if (r.status === 'stall') { await d.clearHalt('in', i.in); continue; } throw new Error(r.status); }
        if (!r.data || r.data.byteLength !== 24) continue;
        const [cmd, a0, a1, len, , magic] = [0, 4, 8, 12, 16, 20].map((o) => r.data.getUint32(o, true));
        if (((cmd ^ 0xffffffff) >>> 0) !== magic || len > MAX_DATA) continue;
        const data = new Uint8Array(len);
        for (let at = 0; at < len;) {
          const b = await d.transferIn(i.in, len - at);
          if (b.status !== 'ok') throw new Error(b.status);
          data.set(new Uint8Array(b.data.buffer, b.data.byteOffset, b.data.byteLength), at); at += b.data.byteLength;
        }
        this._got(cmd, a0, a1, data);
      }
    } catch (e) { this._lost(e); }
  }

  _got(cmd, a0, a1, data) {
    if (cmd === CNXN) {
      this.maxData = Math.min(a1, MAX_DATA); this.banner = dec.decode(data); this.online = true; this.up();
      return;
    }
    if (cmd === AUTH && a0 === 1) {
      // first our signature; a phone that doesn't know our key asks again and then gets the key itself
      if (!this.signed) { this.signed = true; this._send(AUTH, 2, 0, signToken(this.key, data)).catch(this.down); }
      else if (!this.offered) { this.offered = true; this._send(AUTH, 3, 0, enc.encode(publicKeyText(this.key) + '\0')).then(this.asked, this.down); }
      return;
    }
    if (!this.online) return;
    const s = this.streams.get(a1);
    if (cmd === OKAY && s) { if (!s.remote) { s.remote = a0; s.ok(s); } else if (s.acked) { const f = s.acked; s.acked = null; f(); } }
    else if (cmd === WRTE) {
      if (!s) { this._send(CLSE, a1, a0).catch(() => { /* gone */ }); return; }
      this._send(OKAY, s.id, s.remote).catch(() => { /* gone */ });
      s.chunks.push(data); if (s.wake) { const f = s.wake; s.wake = null; f(); }
    } else if (cmd === CLSE && s) { s._end(); }
  }

  _lost(e) {
    if (this.closed) return;
    this.closed = true;
    this.down?.(new PhoneError('unplugged', 'The phone was disconnected. Check the cable.'));
    this.error = e;
    for (const s of [...this.streams.values()]) s._end();
    this.device.close().catch(() => { /* gone */ });
  }

  /** Open a service on the phone; rejects if it isn't there (code 'refused'). */
  async open(service) {
    const s = new Stream(this, this.nextId++);
    s.opened.catch(() => { /* awaited below */ });
    this.streams.set(s.id, s);
    await this._send(OPEN, s.id, 0, enc.encode(service + '\0'));
    return s.opened;
  }

  /** Copy a file to the phone. */
  async push(path, bytes) {
    const s = await this.open('sync:');
    const msg = (id, len, body = new Uint8Array(0)) => { const m = new Uint8Array(8 + body.length); m.set(enc.encode(id)); new DataView(m.buffer).setUint32(4, len, true); m.set(body, 8); return m; };
    const spec = enc.encode(`${path},${0o100644}`);
    await s.write(msg('SEND', spec.length, spec));
    for (let i = 0; i < bytes.length; i += 65536) { const part = bytes.subarray(i, i + 65536); await s.write(msg('DATA', part.length, part)); }
    await s.write(msg('DONE', Math.floor(Date.now() / 1000)));
    let got = new Uint8Array(0);
    while (got.length < 8) { const b = await s.read(); if (!b) break; const g = new Uint8Array(got.length + b.length); g.set(got); g.set(b, got.length); got = g; }
    s.close();
    if (dec.decode(got.subarray(0, 4)) !== 'OKAY') throw new PhoneError('push', `The phone didn’t take the camera program (${dec.decode(got.subarray(8)) || 'no answer'}).`);
  }

  /** Run a command; onLine gets each line it prints. Returns the stream (close it to let go). */
  async shell(command, onLine) {
    const s = await this.open('shell,v2,raw:' + command);
    (async () => {
      let buf = new Uint8Array(0), text = '';
      for (let b; (b = await s.read());) {
        const g = new Uint8Array(buf.length + b.length); g.set(buf); g.set(b, buf.length); buf = g;
        while (buf.length >= 5) {   // packets: kind (1 output, 2 errors, 3 end), length, bytes
          const n = new DataView(buf.buffer, buf.byteOffset).getUint32(1, true);
          if (buf.length < 5 + n) break;
          if (buf[0] === 1 || buf[0] === 2) text += dec.decode(buf.subarray(5, 5 + n));
          buf = buf.slice(5 + n);
        }
        const lines = text.split('\n'); text = lines.pop(); lines.forEach((l) => onLine(l.trimEnd()));
      }
      if (text) onLine(text);
    })();
    return s;
  }

  async close() {
    if (this.closed) return;
    for (const s of [...this.streams.values()]) s.close();
    await this.queue;   // let the goodbyes go out
    this.closed = true;
    await this.device.close().catch(() => { /* gone */ });   // (also ends the read that is waiting)
  }
}
