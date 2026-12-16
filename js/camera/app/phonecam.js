// Phone over USB: the phone's back camera as a source for Capture, at a true 60 or 120 fps and
// without a webcam app. Two ways to the phone, the same pictures:
//  - 'web': this page talks to the phone itself (WebUSB; Opera, Chrome, Edge), so the website can do it;
//  - 'server': CubeLab's own server on this PC does (serve.py + tools/phonecam), when the page came from it.

import { adbInterface, ADB_FILTER, PhoneError } from './adb.js';

const LOCAL = ['127.0.0.1', 'localhost', '[::1]'];
export const USB_PREFIX = 'phone-usb:';
const PICKED = 'cubelab.camera.phonepicked';   // a phone was picked in the browser's list before

const askStatus = () => fetch('/__phone/status', { headers: { 'X-CubeLab': 'phone' }, cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
let status = null;
async function route() {
  const s = LOCAL.includes(location.hostname) ? await (status ||= askStatus()) : null;
  return s && s.ready ? 'server' : navigator.usb && typeof VideoDecoder !== 'undefined' ? 'web' : null;
}
/** The two entries for the camera list, or [] where there is no way to a phone. Asking doesn't touch the phone. */
export async function usbDevices() {
  // (fixed names: a saved setup finds its camera by name, also while the phone isn't plugged in)
  return (await route()) ? [60, 120].map((f) => ({ deviceId: USB_PREFIX + f, label: `Phone over USB · ${f} fps` })) : [];
}

/** The phone this page may use (its serial number). The first time, the browser's own list asks which one. */
async function pickPhone() {
  const find = async () => (await navigator.usb.getDevices()).find(adbInterface);
  let known = await find();
  // (right after a reload the phone may be gone for a second: don't ask for it again because of that)
  for (let i = 0; !known && i < 8 && localStorage.getItem(PICKED); i++) { await new Promise((r) => setTimeout(r, 200)); known = await find(); }
  if (known) return known.serialNumber;
  try {
    const phone = await navigator.usb.requestDevice({ filters: [ADB_FILTER] });
    localStorage.setItem(PICKED, '1');
    return phone.serialNumber;
  } catch (e) {
    throw e.name === 'SecurityError' ? new PhoneError('click', 'The browser only lets you pick the phone right after a click. Press the button once more.')
      : new PhoneError('no-phone', 'No phone picked. If it isn’t in the browser’s list: check the cable (an angled plug may only work one way up), and switch on USB debugging on the phone (Settings → Developer options).');
  }
}

let letGo = Promise.resolve();   // the last camera has released the phone (only one can have it)

export class PhoneCam {
  /** onFrame(frame, t): a VideoFrame (yours to close) and when it was taken (performance.now() clock).
   *  onLink(up, message, retrying): the cable was pulled, or the phone wants an answer / the picture is (back) there. */
  constructor(deviceId, { onFrame, onLink }) {
    this.fps = +deviceId.slice(USB_PREFIX.length);
    this.label = `Phone over USB · ${this.fps} fps`;
    Object.assign(this, { onFrame, onLink });
    this.width = 0; this.height = 0; this.skipped = 0; this.up = false; this.closed = false; this.lastT = -Infinity;
  }

  /** Starts the camera; resolves at its first picture. */
  async start() {
    this.route = await route();
    if (this.route === 'web') this.serial = await pickPhone();   // (first: it needs the click that started this)
    await letGo;
    if (this.closed) throw Object.assign(new Error('Stopped before the phone’s camera was running.'), { name: 'AbortError' });
    return new Promise((resolve, reject) => {
      this.giveUp = reject;
      const w = this.worker = new Worker(new URL('./phoneworker.js', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => {
        if (data.type === 'frame') return this._frame(data);
        if (data.type === 'closed') return undefined;
        if (data.type === 'ask') { this.asked = true; return this.onLink(false, 'Look at the phone: unlock it, tick “Always allow from this computer” and press Allow.', false); }
        if (data.type === 'open') {
          this.width = data.width; this.height = data.height;
          if (!this.up) { this.up = true; if (this.ready || this.asked) this.onLink(true); this.ready = true; }
          return resolve(this);
        }
        if (!this.ready) {
          const e = new PhoneError(data.code, data.message || 'The phone’s video stopped.');
          if (this.asked) this.onLink(false, e.message, false);
          reject(e); return this.close();
        }
        // it ran before: the cable was pulled, or another app took the camera. Keep trying.
        this.up = false;
        if (this.closed) return undefined;
        this._lost(data.message);
        this.retry = setTimeout(() => this._open(), 2000);
        return undefined;
      };
      addEventListener('pagehide', () => this.close(), { once: true });   // (else the phone films on for 10 s more)
      w.onerror = (e) => { if (!this.ready) { reject(new Error(e.message || 'The phone link didn’t load.')); this.close(); } };
      this._open();
    });
  }
  /** Say why it stopped, if the phone told the server. */
  async _lost(message) {
    this.onLink(false, message || 'The phone’s video stopped.', true);
    if (message || this.route !== 'server') return;
    const s = await askStatus();
    if (s && s.ended && !this.up && !this.closed) this.onLink(false, s.ended, true);
  }
  _open() {
    this.worker.postMessage({ type: 'open', fps: this.fps, serial: this.serial, url: this.route === 'server' ? new URL(`/__phone/stream?fps=${this.fps}`, location.href).href : null });
  }

  _frame({ frame, t, skipped }) {
    this.skipped = skipped;
    if (this.closed) { frame.close(); return; }
    // strictly increasing, whatever the clocks do: the recorder and the decoder rely on it
    const at = Math.max(this.lastT + 0.01, t - performance.timeOrigin);
    this.lastT = at;
    try { this.onFrame(frame, at); } finally { if (this.worker) this.worker.postMessage({ type: 'done' }); }
  }

  close() {
    this.closed = true; this.up = false;
    clearTimeout(this.retry);
    if (this.worker) {   // it says goodbye to the phone, which then stops the camera at once
      const w = this.worker; this.worker = null;
      letGo = new Promise((ok) => {
        w.onmessage = ({ data }) => { if (data.type === 'closed') ok(); else if (data.frame) data.frame.close(); };
        setTimeout(ok, 1500);
      }).then(() => w.terminate());
      w.postMessage({ type: 'close' });
    }
    if (!this.ready && this.giveUp) this.giveUp(Object.assign(new Error('Stopped before the phone’s camera was running.'), { name: 'AbortError' }));
  }
}
