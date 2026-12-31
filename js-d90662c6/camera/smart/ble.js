// Bluetooth side of a GAN gen4 smart cube (Web Bluetooth: Edge, Chrome; the cube helper elsewhere). Everything stays between the
// cube and this page. Packet decoding and the move log are in gan4.js.

import { SERVICE, CHR_COMMAND, CHR_STATE, COMMANDS, GanCrypt, MoveLog, cleanMac, crcFits, findMac, macFitsName, parsePacket } from './gan4.js';
import { pickWithHelper, helperCan, NoHelper } from './helper.js';
import { app } from '../../app.js';
import * as C from '../cube/cube.js';

export { helperCan, NoHelper };

export const smartSupported = () => !!(globalThis.navigator && navigator.bluetooth && navigator.bluetooth.requestDevice);

/** 'ok', 'off' (no Bluetooth on this device), or 'blocked': no Web Bluetooth here. Opera 122 has the functions
 *  but answers "Web Bluetooth API globally disabled" to every site, which looks just like an empty cube list. */
export async function bluetoothState() {
  if (!smartSupported()) return 'blocked';
  try { if (await navigator.bluetooth.getAvailability()) return 'ok'; } catch { return 'ok'; }
  return /OPR\//.test(navigator.userAgent) ? 'blocked' : 'off';
}
const EDGE = 'Open CubeLab in Edge or Chrome';
/** What to tell someone in that state ('' when all is well). */
export function bluetoothText(state) {
  if (state === 'off') return 'Bluetooth is off or missing on this device. Switch it on, then try again.';
  if (state !== 'blocked' || app) return ''; // the app reaches the cube by itself
  const who = /OPR\//.test(navigator.userAgent) ? 'Opera blocks Bluetooth for all websites.' : 'This browser can’t use Bluetooth.';
  return helperCan() ? `${who} Start the cube helper on this PC, then press Connect. Or use Edge, which needs no helper.` : `${who} ${EDGE}, on a computer or an Android phone.`;
}

const macKey = (name) => 'cubelab.smart.mac.' + name;
/** the names of the cubes this browser has connected to before */
export const knownCubes = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(macKey(''))).map((k) => k.slice(macKey('').length)); } catch { return []; } };
const loadMac = (name) => { try { return cleanMac(localStorage.getItem(macKey(name))); } catch { return null; } };
const saveMac = (name, mac) => { try { if (loadMac(name) !== mac) localStorage.setItem(macKey(name), mac); } catch { /* ignore */ } };
const forgetMac = (name) => { try { localStorage.removeItem(macKey(name)); } catch { /* ignore */ } };

// GAN cubes advertise their address in the manufacturer data of company ids 0x0001, 0x0101 … 0xFF01
const GAN_COMPANIES = Array.from({ length: 256 }, (_, i) => (i << 8) | 1);

let how = null; // remembered once known, so the browser's own list opens straight from the click
export async function pickCube() {
  if (how !== 'ok') how = await bluetoothState();
  if (how === 'blocked' && helperCan()) return pickWithHelper();
  return navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'GAN' }], optionalServices: [SERVICE], optionalManufacturerData: GAN_COMPANIES });
}

/** One of those again, without a click; waits until it's awake. old: the device this page had. null: this browser needs a click first. */
export async function findKnown(old, signal, looking = () => {}) {
  const known = knownCubes();
  if (how !== 'ok') how = await bluetoothState();
  if (how === 'off') throw new Error('Bluetooth is off on this device');
  if (how === 'blocked') {
    if (!helperCan()) return null;
    const d = await pickWithHelper(signal, looking); if (known.includes(d.name)) return d;
    d.gatt.disconnect(); throw new DOMException('that isn’t your cube', 'NotFoundError');
  }
  // Edge and Chrome only tell a page about earlier cubes with a setting switched on; without it the page needs the one you picked
  const list = old ? [old] : navigator.bluetooth.getDevices ? (await navigator.bluetooth.getDevices()).filter((d) => known.includes(d.name)) : [];
  if (!list.length) return null;
  looking();
  if (!list.every((d) => typeof d.watchAdvertisements === 'function')) return list[0];
  const ctl = new AbortController();
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { signal: ctl.signal });
      for (const d of list) { d.addEventListener('advertisementreceived', () => resolve(d), { signal: ctl.signal }); d.watchAdvertisements({ signal: ctl.signal }).catch(reject); }
    });
  } finally { ctl.abort(); }
}

/** The cube's address from its advertisements, or null (most browsers hide it behind a flag). */
async function advertisedMac(device, timeoutMs = 4000) {
  if (typeof device.watchAdvertisements !== 'function') return null;
  const ctl = new AbortController();
  try {
    return await new Promise((resolve) => {
      const done = setTimeout(() => resolve(null), timeoutMs);
      device.addEventListener('advertisementreceived', (e) => {
        for (const [id, v] of e.manufacturerData || []) {
          if ((id & 0xff) !== 1 || v.byteLength < 6) continue;
          const n = Math.min(9, v.byteLength), b = [];
          for (let i = 1; i <= 6; i++) b.push(v.getUint8(n - i).toString(16));
          const mac = cleanMac(b.join(':'));
          if (mac && macFitsName(mac, device.name) !== false) { clearTimeout(done); resolve(mac); return; }
        }
      }, { signal: ctl.signal });
      device.watchAdvertisements({ signal: ctl.signal }).catch(() => { clearTimeout(done); resolve(null); });
    });
  } finally { ctl.abort(); }
}

/** What you typed as an address. The first four pairs are enough: the cube's name holds the last two. */
const typedAddress = (text, name) => { const end = /_([0-9A-F]{4})$/i.exec(name || ''); return cleanMac(text) || (end && cleanMac(String(text).replace(/[^0-9a-f]/gi, '') + end[1])); };

/** Thrown when the address has to be typed in: a cube whose chip has an address we don't know of. */
export class NeedMac extends Error { constructor(name) { super('address needed'); this.device = name; } }

/** A connected cube. handlers: { move(mv, t), gyro(q, t), state(log), info({name, battery}), packet(bytes, t), closed() }
 *  Every turn arrives, in order; lost packets are asked for again (see MoveLog). state() also runs when the cube's
 *  own state had to be taken over without knowing the turns. */
export class SmartCube {
  constructor(device, handlers) { this.device = device; this.h = handlers; this.log = new MoveLog(); this.name = device.name || 'GAN cube'; this.bad = this.good = this.fits = 0; }

  async connect(typedMac = null) {
    const { device } = this, typed = typedMac && typedAddress(typedMac, this.name), old = loadMac(this.name);
    if (typedMac && !typed) throw new NeedMac(this.name);
    let mac = typed || device.mac || old;
    // kept from the start: a connection that fails for another reason must not cost you typing it again
    if (typed) saveMac(this.name, typed);
    this.crypt = mac ? new GanCrypt(mac) : null; this.heard = [];
    if (!this._bound) { this._bound = true; device.addEventListener('gattserverdisconnected', () => { this.open = false; this.h.closed && this.h.closed(); }); }
    clearInterval(this._timer);
    const gatt = await device.gatt.connect();
    let svc;
    try { svc = await gatt.getPrimaryService(SERVICE); } catch { gatt.disconnect(); throw new Error('this cube speaks a different GAN protocol (only the newest one — i4, 16 ui — is built in)'); }
    this.cmd = await svc.getCharacteristic(CHR_COMMAND);
    const st = await svc.getCharacteristic(CHR_STATE);
    const hear = (e) => {
      const v = e.target.value, t = performance.now();
      this._packet(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), t);
    };
    st.addEventListener('characteristicvaluechanged', hear); this._deaf = () => st.removeEventListener('characteristicvaluechanged', hear);
    await st.startNotifications();
    this.open = true;
    if (!mac) {
      mac = await this._workOutMac() || await advertisedMac(device);
      if (!mac) { const quiet = this.heard.length < 3; this.close(); if (quiet) throw new Error('the cube didn’t say anything. Turn a layer and connect again.'); throw new NeedMac(this.name); }
      this.crypt = new GanCrypt(mac);
    }
    // a wrong address turns everything into noise (about 1 packet in 16 still looks like one of ours).
    // No state is no proof: on a phone the first answer is sometimes late or lost, so ask again
    const noise = (n) => this.bad >= n && this.bad > 4 * this.good;
    // no checksum fits: the address is wrong (saved, or typed with a slip), and the packets say which one is right
    let right; const other = () => !this.fits && this.heard.length >= 3 && !!(right ??= findMac(this.name, this.heard) || '') && right !== mac;
    const ask = async () => {
      await this.send(COMMANDS.hardware());
      await this.send(COMMANDS.facelets());
      await this.send(COMMANDS.battery());
      for (let i = 1; i <= 80 && this.log.last === null && this.open && !other() && !noise(10); i++) {
        await new Promise((r) => setTimeout(r, 100));
        if (i % 10 === 0 && this.log.last === null && this.open) this.send(COMMANDS.facelets()).catch(() => {});
      }
    };
    await ask();
    if (this.open && other()) { mac = right; this.crypt = new GanCrypt(mac); this.log = new MoveLog(); this.bad = this.good = 0; await ask(); }
    if (this.log.last === null) {
      const wrong = noise(3); this.close();
      if (!wrong) throw new Error('the cube didn’t answer. Turn a layer and connect again.');
      if (typed) { if (old && old !== typed) saveMac(this.name, old); else forgetMac(this.name); }
      throw new NeedMac(this.name);
    }
    saveMac(this.name, mac);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // so the browser doesn't clear it when space runs low
    // a real GAN i4 leaves the first battery question unanswered, right behind the other two
    this._timer = setInterval(() => (this.open ? this._chase(performance.now()) : clearInterval(this._timer)), 100);
    for (const ms of [1500, 6000]) setTimeout(() => { if (this.open && this.battery == null) this.send(COMMANDS.battery()).catch(() => {}); }, ms);
    return this;
  }
  /** The cube talks by itself (tilts, 10 a second; a cube without a gyro when you turn it), and that is enough to find its address. */
  async _workOutMac() {
    for (let i = 0, seen = 0; i < 60 && this.open; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (this.heard.length < 3 || this.heard.length === seen) continue;
      seen = this.heard.length;
      const mac = findMac(this.name, this.heard); if (mac) return mac;
      if (seen >= 9) return null; // plenty heard, and it's none of the addresses we know of
    }
    return null;
  }

  // one write at a time: the Bluetooth stack rejects overlapping ones
  send(msg) {
    const run = () => this.cmd.writeValueWithResponse ? this.cmd.writeValueWithResponse(this.crypt.encrypt(msg)) : this.cmd.writeValue(this.crypt.encrypt(msg));
    this._q = (this._q || Promise.resolve()).catch(() => {}).then(run);
    return this._q;
  }

  _packet(raw, t) {
    if (this.heard.length < 9) this.heard.push(Uint8Array.from(raw));
    if (!this.crypt) return; // still working out the address
    const b = this.crypt.decrypt(raw), p = parsePacket(b);
    if (crcFits(b)) this.fits++;
    if (!p) { this.bad++; return; }
    this.good++;
    if (this.h.packet) this.h.packet(b, t);
    if (p.type === 'gyro') { this.h.gyro && this.h.gyro(p.q, t); return; }
    if (p.type === 'battery') { this.battery = p.level; this.h.info && this.h.info(this); return; }
    if (p.type === 'name') { this.model = p.name; this.h.info && this.h.info(this); return; }
    if (p.type === 'bye') { this.close(); return; }
    this._out(this.log.push(p, t).moves, t, p.type === 'state');
    this._chase(t);
  }
  _out(moves, t, state) {
    for (const mv of moves) this.h.move && this.h.move(mv, t);
    if (moves.length || state) this.h.state && this.h.state(this.log);
  }
  /** Ask for what is missing, or settle for the cube's own state when it never comes. */
  _chase(t) {
    const done = this.log.giveUp(t);
    if (done) { this._out(done.moves, t, true); return; }
    const ask = this.log.due(t);
    if (ask) this.send(ask.state ? COMMANDS.facelets() : COMMANDS.history(ask.history.serial, ask.history.count)).catch(() => {});
  }

  /** You say the cube in your hands is solved: start its state over. Asked again if the cube ignores it. */
  async resetSolved() {
    const was = this.log.state;
    for (let i = 0; i < 3 && this.open; i++) {
      await this.send(COMMANDS.reset());
      const log = this.log = new MoveLog();
      await this.send(COMMANDS.facelets());
      for (let k = 0; k < 10 && this.open && log.last === null; k++) await new Promise((r) => setTimeout(r, 60));
      if (log.last !== null && !(was && C.equal(log.state, was) && !C.isSolved(was))) return true;
    }
    return false;
  }
  close() { this.open = false; clearInterval(this._timer); if (this._deaf) this._deaf(); try { this.device.gatt.disconnect(); } catch { /* already gone */ } }
}
