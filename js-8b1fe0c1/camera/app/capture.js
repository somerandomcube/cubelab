// Camera capture for the product pages: open a camera (DroidCam/phone preferred), measure the
// real frame rate from frame timestamps, try a short exposure, and hand analysis frames
// (downscaled, optionally un-mirrored) to a callback without ever queueing a backlog.
// Two kinds of camera: webcams (getUserMedia), and the phone over USB (phonecam.js), whose frames
// come with the phone camera's own time stamps. Everything after `open` is the same for both.

import { PhoneCam, usbDevices, USB_PREFIX } from './phonecam.js';
import { noCard } from './cores.js';

/** open() of a camera that was closed, or changed for another one, while it was still starting: nothing to tell anybody. */
const dropped = () => Object.assign(new Error('Another camera was opened, or this one was switched off.'), { name: 'AbortError' });

export class Capture {
  constructor(video) {
    this.video = video; this.turn = 0;   // counts every open and close
    this.stream = null; this.track = null;
    this.times = []; this.diffs = []; this.dropped = 0; this.delivered = 0; this.camFrames = 0;
    this.running = false; this.busy = 0;   // pictures being worked on
    this.exposure = 'unknown';
    this.usb = null;          // the phone over USB, while that is the camera
    this.turned = false;      // the camera hangs upside down: turn its picture by 180°
    this.onLink = null;       // (up, message, retrying): the phone's picture is there / isn't, and why
  }

  async devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const cams = all.filter((d) => d.kind === 'videoinput').map((d) => ({ deviceId: d.deviceId, label: d.label || 'camera ' + d.deviceId.slice(0, 6) }));
    return cams.concat(await usbDevices());
  }

  /** Index of the device to suggest: the one you picked last time, else a phone-as-webcam app. */
  static preferred(devs) {
    let last = null;
    try { last = localStorage.getItem('cubelab.camera.device'); } catch { /* ignore */ }
    const j = last ? devs.findIndex((d) => d.label === last) : -1;
    if (j >= 0) return j;
    const i = devs.findIndex((d) => /droid|iriun|phone|epoccam|camo/i.test(d.label) && !d.deviceId.startsWith(USB_PREFIX));
    return i >= 0 ? i : 0;
  }

  /** like: { srcWidth, srcHeight } of a saved setup: the same picture size again (another one can show another part of the room).
   *  Throws an AbortError when close() or another open() came before it was done; its own camera is off then. */
  async open(deviceId, { like = null } = {}) {
    this.close(); const turn = this.turn;
    if (deviceId && deviceId.startsWith(USB_PREFIX)) return this._openUsb(deviceId);
    const ask = async (video) => {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: deviceId ? { exact: deviceId } : undefined, ...video } });
      if (turn !== this.turn) { s.getVideoTracks().forEach((t) => t.stop()); throw dropped(); }   // or its light would stay on
      return s;
    };
    // Pictures a second count for more than pixels (turns at 10 a second: 60 pictures a second read right, 30 don't;
    // the tracker works at 960 wide anyway). Left to choose, a browser takes 1080p at 30 over 720p at 60.
    if (like) this.stream = await ask({ width: { ideal: like.srcWidth }, height: { ideal: like.srcHeight }, frameRate: { ideal: 60 } });
    else {
      try { this.stream = await ask({ width: { min: 1280, ideal: 1920 }, height: { min: 720, ideal: 1080 }, frameRate: { min: 50, ideal: 60 } }); } catch (e) {
        if (e.name !== 'OverconstrainedError') throw turn === this.turn ? e : dropped();
        this.stream = await ask({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } });
      }
    }
    this.track = this.stream.getVideoTracks()[0];
    this.video.srcObject = this.stream; this.video.muted = true; this.video.playsInline = true;
    try { await this.video.play(); } catch (e) { throw turn === this.turn ? e : dropped(); }   // another picture was put in while it started
    if (turn === this.turn) await this._shortExposure();
    if (turn !== this.turn) throw dropped();
    this._reset();
    this._tick();
    return this.settings();
  }

  /** A short exposure where the driver allows it (less motion blur; most phone-webcam apps don't): the shortest one that
   *  still gives a bright enough picture, or the camera's own choice in a dark room. */
  async _shortExposure() {
    const track = this.track, caps = track.getCapabilities ? track.getCapabilities() : {}, set = (x) => track.applyConstraints({ advanced: [x] });
    this.exposure = 'not exposed by this camera';
    if (!caps.exposureMode || !caps.exposureMode.includes('manual') || !caps.exposureTime) return;
    try {
      const { min, max } = caps.exposureTime, tried = new Set();   // in tenths of a millisecond
      for (const ms of [2, 4, 8, 16]) {
        const e = Math.max(min, Math.min(max, ms * 10)); if (tried.has(e)) continue; tried.add(e);
        await set({ exposureMode: 'manual', exposureTime: e }); await new Promise((r) => { setTimeout(r, 300); });
        if (this.track !== track) return;   // another camera was opened meanwhile
        if (this.brightness() >= 70) { this.exposure = `short: ${+(e / 10).toFixed(1)} ms`; return; }
      }
      if (caps.exposureMode.includes('continuous')) await set({ exposureMode: 'continuous' });
      this.exposure = 'automatic: too dark here for a short one';
    } catch { this.exposure = 'available, but refused'; }
  }
  /** mean brightness of the picture now, 0–255 */
  brightness() {
    const c = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true }); c.drawImage(this.video, 0, 0, 32, 18);
    const d = c.getImageData(0, 0, 32, 18).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; return s / (d.length / 4);
  }

  /** The phone over USB. Its pictures also go to the <video> as a stream, for the preview only. */
  async _openUsb(deviceId) {
    if (typeof MediaStreamTrackGenerator === 'undefined' || typeof VideoDecoder === 'undefined') {
      throw Object.assign(new Error('This browser can’t show the phone’s video (no WebCodecs). Use Edge, Chrome or Opera.'), { name: 'PhoneError' });
    }
    const usb = this.usb = new PhoneCam(deviceId, {
      onFrame: (frame, t) => this._usbFrame(frame, t),
      onLink: (up, message, retrying) => { if (this.onLink) this.onLink(up, message, retrying); },
    });
    this.track = new MediaStreamTrackGenerator({ kind: 'video' });
    this.preview = this.track.writable.getWriter();
    const stream = new MediaStream([this.track]);
    this.video.srcObject = stream; this.video.muted = true; this.video.playsInline = true;
    this.times = []; this.diffs = [];
    try { await usb.start(); } catch (e) { if (this.usb !== usb) throw dropped(); this.close(); throw e; }
    if (this.usb !== usb) throw dropped();
    this.stream = stream;
    this.video.play().catch(() => { /* the preview only */ });
    this.exposure = 'the phone sets it by itself';
    this._reset();
    return this.settings();
  }

  _reset() {
    this.times = []; this.dropped = 0; this.delivered = 0; this.camFrames = 0; this.lastT = undefined;
    this.diffs = []; this.thumbPrev = null; this.thumbT = 0;
    const { label } = this.settings();
    try { if (label) localStorage.setItem('cubelab.camera.device', label); } catch { /* ignore */ }
  }

  settings() {
    if (this.usb) return { width: this.usb.width, height: this.usb.height, frameRate: this.usb.fps, label: this.usb.label };
    const s = this.track ? this.track.getSettings() : {};
    return { width: s.width || this.video.videoWidth, height: s.height || this.video.videoHeight, frameRate: s.frameRate, label: this.track ? this.track.label : '' };
  }

  /** Frame rate measured from the last ~2 s of frame timestamps (not what the driver claims). */
  fps() {
    const t = this.times;
    if (this.usb && !this.usb.up) return null;   // the cable is out
    return t.length > 10 ? (t.length - 1) / ((t[t.length - 1] - t[0]) / 1000) : null;
  }

  /** What a clip recorder needs to know: a camera over 60 fps gets more bits, so that each picture keeps its quality. */
  clipRate(bitrate = 3_000_000) {
    const fps = this.usb ? this.usb.fps : 60;
    return { fps, bitrate: Math.round(bitrate * Math.max(1, (fps / 60) ** 0.75)) };
  }

  /** True when the camera keeps sending the very same picture (a phone-webcam app that isn't
   *  connected sends a still placeholder): ~2 s of thumbnails that don't change at all. */
  frozen() {
    return !this.usb && this.diffs.length >= 6 && Math.max(...this.diffs) < 0.25;
  }
  _thumb(now) {
    if (now - this.thumbT < 300) return;
    this.thumbT = now;
    if (!this.thumbCtx) this.thumbCtx = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true });
    this.thumbCtx.drawImage(this.video, 0, 0, 32, 18);
    const d = this.thumbCtx.getImageData(0, 0, 32, 18).data;
    const g = new Float32Array(32 * 18);
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    if (this.thumbPrev) {
      let s = 0; for (let i = 0; i < g.length; i++) s += Math.abs(g[i] - this.thumbPrev[i]);
      this.diffs.push(s / g.length); if (this.diffs.length > 8) this.diffs.shift();
    }
    this.thumbPrev = g;
  }

  _tick() {
    const v = this.video, stream = this.stream;
    if (!stream || this.usb) return;
    v.requestVideoFrameCallback((now, md) => {
      if (this.stream !== stream) return;   // another camera was opened meanwhile
      // always later than the last one, also when the camera's clock steps back a little: the recorder and the decoder rely on it
      const t = this.lastT = Math.max((this.lastT ?? -Infinity) + 0.1, md.captureTime ?? md.expectedDisplayTime ?? now);
      this.times.push(t); if (this.times.length > 120) this.times.shift();
      this.camFrames++;
      try { this._thumb(now); } catch { /* ignore */ }
      if (this.running) this._deliver(t);
      this._tick();
    });
  }

  /** One picture from the phone: the same steps as _tick, with the camera's own time. */
  _usbFrame(frame, t) {
    const a = performance.now(), l = this.usbLoad;
    this.times.push(t); if (this.times.length > 120) this.times.shift();
    this.camFrames++;
    this.usbPic = frame;
    if (this.running) this._deliver(t);   // (copies the picture before it returns)
    this.usbPic = null;
    if (this.preview && this.preview.desiredSize > 0) this.preview.write(frame).catch(() => frame.close());   // (closes it)
    else frame.close();
    if (l) { l.n++; l.work += performance.now() - a; l.late = Math.max(l.late, a - t); }
  }
  /** How this browser kept up with the phone since start(): pictures used and left out, ms of work for each, the oldest one. */
  load() {
    const l = this.usbLoad;
    return this.usb && l && l.n ? { pictures: l.n, skipped: this.usb.skipped - l.skipped0, workMs: +(l.work / l.n).toFixed(2), lateMaxMs: Math.round(l.late) } : null;
  }

  /** Analysis frames → onFrame(img, t) (awaited; frames arriving meanwhile are dropped, counted). */
  /** more(): may a second picture be handed over while the first is still being worked on? (never a third) */
  start(onFrame, { maxWidth = 960, flip = false, turned = this.turned, more = null } = {}) {
    this.onFrame = onFrame; this.more = more; this.flip = flip; this.maxWidth = maxWidth; this.setTurned(turned);
    const { width: W, height: H } = this.usb ? this.usb : { width: this.video.videoWidth, height: this.video.videoHeight };
    const k = Math.min(1, maxWidth / W);
    this.aw = Math.round(W * k); this.ah = Math.round(H * k);
    this.canvas = new OffscreenCanvas(this.aw, this.ah);
    // the phone's pictures are on the graphics card: shrinking them there takes 0.1 ms (+5 ms to read the
    // small one back); a canvas in main memory reads the whole 1080p picture back first, 13 ms each. In a browser
    // without a graphics card they are in main memory already: 3.3 ms that way, 5.9 the other
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: !this.usb || noCard() });
    this.running = true; this.busy = 0;
    this.usbLoad = { n: 0, work: 0, late: 0, skipped0: this.usb ? this.usb.skipped : 0 };
  }
  stop() { this.running = false; }
  setFlip(flip) { this.flip = flip; }
  setTurned(on) { this.turned = !!on; this.video.classList.toggle('turned', this.turned); }

  async _deliver(t) {
    if (this.busy && (this.busy > 1 || !this.more || !this.more())) { this.dropped++; return; }
    this.busy++;
    try {
      const { ctx, aw, ah } = this;
      const g0 = performance.now();
      const mx = this.flip !== this.turned, my = this.turned;   // turned by 180° = mirrored both ways
      ctx.setTransform(mx ? -1 : 1, 0, 0, my ? -1 : 1, mx ? aw : 0, my ? ah : 0);
      ctx.drawImage(this.usbPic || this.video, 0, 0, aw, ah);
      if (this.onCanvas) this.onCanvas(this.canvas, t);   // the recorder gets exactly the analysed frame
      if (this.recordOnly) { this.delivered++; return; }  // training drills: every camera frame, no analysis
      const img = ctx.getImageData(0, 0, aw, ah);
      this.lastGrabMs = performance.now() - g0;
      this.delivered++;
      await this.onFrame(img, t);
    } finally { this.busy = Math.max(0, this.busy - 1); }
  }

  close() {
    this.turn++; this.running = false;
    if (this.usb) { this.usb.close(); this.usb = null; }
    if (this.preview) { this.preview.close().catch(() => { /* already closed */ }); this.preview = null; }
    if (this.track) this.track.stop();
    this.stream = null; this.track = null;
  }
}
