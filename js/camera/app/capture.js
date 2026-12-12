// Camera capture for the product pages: open a camera (DroidCam/phone preferred), measure the
// real frame rate from frame timestamps, try a short exposure, and hand analysis frames
// (downscaled, optionally un-mirrored) to a callback without ever queueing a backlog.

export class Capture {
  constructor(video) {
    this.video = video;
    this.stream = null; this.track = null;
    this.times = []; this.dropped = 0; this.delivered = 0; this.camFrames = 0;
    this.running = false; this.busy = false;
    this.exposure = 'unknown';
  }

  async devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'videoinput').map((d) => ({ deviceId: d.deviceId, label: d.label || 'camera ' + d.deviceId.slice(0, 6) }));
  }

  /** Index of the device to suggest: the one you picked last time, else a phone-as-webcam app. */
  static preferred(devs) {
    let last = null;
    try { last = localStorage.getItem('cubelab.camera.device'); } catch { /* ignore */ }
    const j = last ? devs.findIndex((d) => d.label === last) : -1;
    if (j >= 0) return j;
    const i = devs.findIndex((d) => /droid|iriun|phone|epoccam|camo/i.test(d.label));
    return i >= 0 ? i : 0;
  }

  async open(deviceId) {
    this.close();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } } });
    this.track = this.stream.getVideoTracks()[0];
    this.video.srcObject = this.stream; this.video.muted = true; this.video.playsInline = true;
    await this.video.play();
    // short exposure where the driver allows it (less motion blur); most phone-webcam apps don't
    const caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    this.exposure = 'not exposed by this camera';
    if (caps.exposureMode && caps.exposureMode.includes('manual') && caps.exposureTime) {
      try {
        await this.track.applyConstraints({ advanced: [{ exposureMode: 'manual', exposureTime: Math.max(caps.exposureTime.min, Math.min(caps.exposureTime.max, 20)) }] });
        this.exposure = 'set short (manual)';
      } catch { this.exposure = 'available, but refused'; }
    }
    this.times = []; this.dropped = 0; this.delivered = 0; this.camFrames = 0;
    this.diffs = []; this.thumbPrev = null; this.thumbT = 0;
    try { if (this.track.label) localStorage.setItem('cubelab.camera.device', this.track.label); } catch { /* ignore */ }
    this._tick();
    return this.settings();
  }

  settings() {
    const s = this.track ? this.track.getSettings() : {};
    return { width: s.width || this.video.videoWidth, height: s.height || this.video.videoHeight, frameRate: s.frameRate, label: this.track ? this.track.label : '' };
  }

  /** Frame rate measured from the last ~2 s of frame timestamps (not what the driver claims). */
  fps() {
    const t = this.times;
    return t.length > 10 ? (t.length - 1) / ((t[t.length - 1] - t[0]) / 1000) : null;
  }

  /** True when the camera keeps sending the very same picture (a phone-webcam app that isn't
   *  connected sends a still placeholder): ~2 s of thumbnails that don't change at all. */
  frozen() {
    return this.diffs.length >= 6 && Math.max(...this.diffs) < 0.25;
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
    const v = this.video;
    if (!this.stream) return;
    v.requestVideoFrameCallback((now, md) => {
      const t = md.captureTime ?? md.expectedDisplayTime ?? now;
      this.times.push(t); if (this.times.length > 120) this.times.shift();
      this.camFrames++;
      try { this._thumb(now); } catch { /* ignore */ }
      if (this.running) this._deliver(t);
      this._tick();
    });
  }

  /** Analysis frames → onFrame(img, t) (awaited; frames arriving meanwhile are dropped, counted). */
  start(onFrame, { maxWidth = 960, flip = false } = {}) {
    this.onFrame = onFrame; this.flip = flip; this.maxWidth = maxWidth;
    const { videoWidth: W, videoHeight: H } = this.video;
    const k = Math.min(1, maxWidth / W);
    this.aw = Math.round(W * k); this.ah = Math.round(H * k);
    this.canvas = new OffscreenCanvas(this.aw, this.ah);
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.running = true; this.busy = false;
  }
  stop() { this.running = false; }
  setFlip(flip) { this.flip = flip; }

  async _deliver(t) {
    if (this.busy) { this.dropped++; return; }
    this.busy = true;
    try {
      const { ctx, aw, ah } = this;
      const g0 = performance.now();
      ctx.setTransform(this.flip ? -1 : 1, 0, 0, 1, this.flip ? aw : 0, 0);
      ctx.drawImage(this.video, 0, 0, aw, ah);
      if (this.onCanvas) this.onCanvas(this.canvas, t);   // the recorder gets exactly the analysed frame
      if (this.recordOnly) { this.delivered++; return; }  // training drills: every camera frame, no analysis
      const img = ctx.getImageData(0, 0, aw, ah);
      this.lastGrabMs = performance.now() - g0;
      this.delivered++;
      await this.onFrame(img, t);
    } finally { this.busy = false; }
  }

  close() {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach((tr) => tr.stop());
    this.stream = null; this.track = null;
  }
}
