// Clip recorder: WebCodecs VideoEncoder → WebM (webm-muxer, MIT, pinned), fed the very frames the
// tracker analysed, each stamped with its capture time. So replay sync is exact by construction:
// video time τ (s) ↔ capture time t0 + 1000·τ (ms), the same clock as the tracked moves.
// (webm-muxer is finished but no longer developed — its author moved on to Mediabunny, MPL-2.0;
// it only has to write a WebM file here, which it does.)
// Without WebCodecs (e.g. Firefox) there is no recording: the page says so.

const MUXER_URL = new URL('../../../vendor/webm-muxer/webm-muxer.mjs', import.meta.url).href;   // 5.1.4, ours to serve
let muxerMod = null;
const loadMuxer = () => (muxerMod ||= import(MUXER_URL));

const CODECS = [
  { codec: 'vp09.00.40.08', webm: 'V_VP9' },   // level 4: up to 1080p (1.0 is meant for 256 pixels wide)
  { codec: 'vp8', webm: 'V_VP8' },
];

export const recordingSupported = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

async function pickCodec(width, height, bitrate, fps) {
  for (const c of CODECS) {
    const cfg = { codec: c.codec, width, height, bitrate, framerate: fps, latencyMode: 'realtime' };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { ...c, cfg }; } catch { /* next */ }
  }
  return null;
}

export class ClipRecorder {
  constructor({ width, height, fps = 60, bitrate = 3_000_000, keyEveryMs = 500 }) {
    // encoders want even sizes
    this.width = width - (width % 2); this.height = height - (height % 2);
    Object.assign(this, { fps, bitrate, keyEveryMs });
    this.t0 = null; this.frames = 0; this.dropped = 0; this.lastKey = -Infinity; this.error = null; this.ready = false;
  }

  async start() {
    const [{ Muxer, ArrayBufferTarget }, c] = await Promise.all([loadMuxer(), pickCodec(this.width, this.height, this.bitrate, this.fps)]);
    if (!c) throw new Error('no WebM video encoder available');
    this.codec = c.codec;
    this.muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: c.webm, width: this.width, height: this.height, frameRate: this.fps },
      firstTimestampBehavior: 'offset' });
    this.encoder = new VideoEncoder({ output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta), error: (e) => { this.error = e; } });
    this.encoder.configure(c.cfg);
    this.ready = true;
    return this;
  }

  /** source: a canvas / OffscreenCanvas / ImageBitmap holding the analysed frame; t: its capture time (ms).
   *  Returns false if the frame was dropped (encoder busy). */
  add(source, t) {
    if (!this.ready || this.error) return false;
    if (this.encoder.encodeQueueSize > 8) { this.dropped++; return false; }   // never build a backlog
    if (this.t0 === null) this.t0 = t;
    if (this.tLast !== undefined && t <= this.tLast) t = this.tLast + 0.1;   // the file format wants times that go up
    this.tLast = t;
    const frame = new VideoFrame(source, { timestamp: Math.round((t - this.t0) * 1000) });
    const key = t - this.lastKey >= this.keyEveryMs;
    if (key) this.lastKey = t;
    try { this.encoder.encode(frame, { keyFrame: key }); this.frames++; } finally { frame.close(); }
    return true;
  }

  /** Finish: { blob, t0, frames, dropped, codec, width, height, bytes } */
  async stop() {
    if (!this.ready) return null;
    this.ready = false;
    await this.encoder.flush();
    this.encoder.close();
    if (this.error) throw this.error;
    this.muxer.finalize();
    const blob = new Blob([this.muxer.target.buffer], { type: 'video/webm' });
    return { blob, t0: this.t0, frames: this.frames, dropped: this.dropped, codec: this.codec, width: this.width, height: this.height, bytes: blob.size };
  }

  cancel() { if (this.ready) { this.ready = false; try { this.encoder.close(); } catch { /* ignore */ } } }
}
