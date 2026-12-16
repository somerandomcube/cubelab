// Phone over USB: the phone's back camera as a source for Capture, at a true 60 or 120 fps and
// without a webcam app. It needs CubeLab's own server on this PC (serve.py + tools/phonecam);
// the published site has no such server, so the choice isn't listed there.

const LOCAL = ['127.0.0.1', 'localhost', '[::1]'];
export const USB_PREFIX = 'phone-usb:';

const askStatus = () => fetch('/__phone/status', { headers: { 'X-CubeLab': 'phone' }, cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
let status = null;
/** The two entries for the camera list, or [] where the link isn't available. Asking doesn't touch the phone. */
export async function usbDevices() {
  if (!LOCAL.includes(location.hostname)) return [];
  const s = await (status ||= askStatus());
  // (fixed names: a saved setup finds its camera by name, also while the phone isn't plugged in)
  return s && s.ready ? s.fps.map((f) => ({ deviceId: USB_PREFIX + f, label: `Phone over USB · ${f} fps` })) : [];
}

export class PhoneCam {
  /** onFrame(frame, t): a VideoFrame (yours to close) and when it was taken (performance.now() clock).
   *  onLink(up, message): the cable was pulled / it is back. */
  constructor(deviceId, { onFrame, onLink }) {
    this.fps = +deviceId.slice(USB_PREFIX.length);
    this.label = `Phone over USB · ${this.fps} fps`;
    Object.assign(this, { onFrame, onLink });
    this.width = 0; this.height = 0; this.skipped = 0; this.up = false; this.closed = false; this.lastT = -Infinity;
  }

  /** Starts the camera; resolves at its first picture. */
  start() {
    return new Promise((resolve, reject) => {
      this.giveUp = reject;
      const w = this.worker = new Worker(new URL('./phoneworker.js', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => {
        if (data.type === 'frame') return this._frame(data);
        if (data.type === 'open') {
          this.width = data.width; this.height = data.height;
          if (!this.up) { this.up = true; if (this.ready) this.onLink(true); this.ready = true; }
          return resolve(this);
        }
        if (!this.ready) { reject(Object.assign(new Error(data.message || 'The phone’s video stopped.'), { name: 'PhoneError', code: data.code })); return this.close(); }
        // it ran before: the cable was pulled, or another app took the camera. Keep trying.
        this.up = false;
        if (this.closed) return undefined;
        this._lost(data.message);
        this.retry = setTimeout(() => this._open(), 2000);
        return undefined;
      };
      w.onerror = (e) => { if (!this.ready) { reject(new Error(e.message || 'The phone link didn’t load.')); this.close(); } };
      this._open();
    });
  }
  /** Say why it stopped, if the phone told the server. */
  async _lost(message) {
    this.onLink(false, message || 'The phone’s video stopped.');
    if (message) return;
    const s = await askStatus();
    if (s && s.ended && !this.up && !this.closed) this.onLink(false, s.ended);
  }
  _open() { this.worker.postMessage({ type: 'open', url: new URL(`/__phone/stream?fps=${this.fps}`, location.href).href }); }

  _frame({ frame, t, skipped }) {
    this.skipped = skipped;
    if (this.closed) { frame.close(); return; }
    // strictly increasing, whatever the clocks do: the recorder and the decoder rely on it
    const at = Math.max(this.lastT + 0.01, t - performance.timeOrigin);
    this.lastT = at;
    try { this.onFrame(frame, at); } finally { this.worker.postMessage({ type: 'done' }); }
  }

  close() {
    this.closed = true; this.up = false;
    clearTimeout(this.retry);
    if (this.worker) this.worker.terminate();   // ends the request; the server then lets go of the camera
    if (!this.ready && this.giveUp) this.giveUp(Object.assign(new Error('Stopped before the phone’s camera was running.'), { name: 'AbortError' }));
  }
}
