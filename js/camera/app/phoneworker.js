// Phone over USB, off the page's main thread: reads the camera stream that serve.py relays
// (tools/phonecam/phonecam.py), splits it into packets, decodes them (WebCodecs) and posts the
// pictures with the time each one was taken. The page keeps its thread for tracking, and a busy
// page can't make pictures arrive late: their times come from the phone's camera, not from arrival.
//
// in:  { type:'open', url }              out: { type:'open', width, height } | { type:'error', code, message }
//      { type:'done' } (a picture used)       { type:'frame', frame, t } (t: ms, epoch) | { type:'ended' }

// Pictures posted and not yet used. Beyond this they are dropped here: a page too busy for the frame rate
// must see fewer pictures, not older ones. (Measured at 120 fps with a page taking 25 ms per picture:
// 6 → 0.14 s behind, steady; 12 → the decoder ran out of pictures first and fell behind without limit.)
const MAX_OUT = 6;

let abort = null, decoder = null, out = 0, skipped = 0, codec = null, opened = false;

const fail = (code, message) => postMessage({ type: 'error', code, message });

/** Phone clock (µs, from the camera) → this PC's clock (ms, epoch). Every packet arrives a little
 *  late, by a varying amount; the fastest ones show the true offset. It is followed slowly, because
 *  the two clocks drift apart by a few ms per minute, without ever disturbing the spacing of frames. */
class PhoneClock {
  constructor() { this.off = null; this.bucket = null; this.best = []; this.t0 = null; }
  arrived(us, now) {
    const d = now - us / 1000;
    // the phone restarted, or its clock jumped: start over
    if (this.off !== null && Math.abs(d - this.off) > 5000) { this.off = null; this.best = []; this.bucket = null; this.t0 = null; }
    if (this.t0 === null) this.t0 = now;
    const b = Math.floor(now / 2000);
    if (b !== this.bucket) { this.bucket = b; this.best.push(d); if (this.best.length > 15) this.best.shift(); }   // fastest per 2 s, last 30 s
    else this.best[this.best.length - 1] = Math.min(this.best[this.best.length - 1], d);
    const want = Math.min(...this.best);
    if (this.off === null || now - this.t0 < 1000) this.off = this.off === null ? want : Math.min(this.off, want);
    else { const step = 0.002 * Math.max(0, now - this.last); this.off += Math.max(-step, Math.min(step, want - this.off)); }   // at most 2 ms per second
    this.last = now;
  }
  time(us) { return us / 1000 + this.off; }
}
const clock = new PhoneClock();

function newDecoder() {
  return new VideoDecoder({
    output: (frame) => {
      if (out >= MAX_OUT) { skipped++; frame.close(); return; }
      out++;
      if (!opened) { opened = true; postMessage({ type: 'open', width: frame.displayWidth, height: frame.displayHeight }); }
      postMessage({ type: 'frame', frame, t: clock.time(frame.timestamp), skipped }, [frame]);
    },
    error: (e) => { fail('decode', `This browser couldn’t decode the phone’s video (${e.message}).`); if (abort) abort.abort(); },
  });
}

/** "avc1.PPCCLL" from the sequence header (the bytes after 00 00 00 01 67). */
function codecOf(config) {
  for (let i = 0; i + 4 < config.length; i++) {
    if (config[i] === 1 && (config[i + 1] & 31) === 7) return 'avc1.' + [config[i + 2], config[i + 3], config[i + 4]].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  return null;
}

async function open(url) {
  abort = new AbortController(); opened = false; out = 0; codec = null;
  let res;
  try { res = await fetch(url, { headers: { 'X-CubeLab': 'phone' }, signal: abort.signal, cache: 'no-store' }); } catch {
    fail('server', 'CubeLab’s own server isn’t answering (serve.py). Is it still running?'); return;
  }
  if (!res.ok) {
    const e = await res.json().catch(() => ({ error: 'server', message: `The phone link answered ${res.status}.` }));
    fail(e.error, e.message); return;
  }
  if (typeof VideoDecoder === 'undefined') { abort.abort(); fail('decode', 'This browser can’t decode the phone’s video (no WebCodecs). Use Edge, Chrome or Opera.'); return; }
  const reader = res.body.getReader();
  let buf = new Uint8Array(1 << 20), have = 0, config = null;
  const need = async (n) => {
    while (have < n) {
      const { value, done } = await reader.read();
      if (done) return false;
      if (have + value.length > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, have + value.length)); b.set(buf.subarray(0, have)); buf = b; }
      buf.set(value, have); have += value.length;
    }
    return true;
  };
  let at = 0;   // start of the packet being read
  const take = async (n) => {
    if (at + n > have) {   // move the rest to the front, then read on
      buf.copyWithin(0, at, have); have -= at; at = 0;
      if (!(await need(n))) return null;
    }
    const b = buf.subarray(at, at + n); at += n; return b;
  };
  try {
    const id = await take(4);
    if (!id || String.fromCharCode(...id) !== 'h264') throw new Error('not an H.264 stream');
    decoder = newDecoder();
    for (;;) {
      const h = await take(12);
      if (!h) break;
      const v = new DataView(h.buffer, h.byteOffset, 12), hi = v.getUint32(0);
      if (hi >>> 31) continue;   // a size packet; the decoder finds the size itself
      const us = (hi & 0x1fffffff) * 2 ** 32 + v.getUint32(4), isConfig = !!(hi & 0x40000000), isKey = !!(hi & 0x20000000), size = v.getUint32(8);
      const data = await take(size);
      if (!data) break;
      if (isConfig) {
        config = data.slice();
        const c = codecOf(config);
        if (c !== codec) {
          codec = c;
          const cfg = { codec: c, optimizeForLatency: true };
          if (!c || !(await VideoDecoder.isConfigSupported(cfg)).supported) throw new Error(`this browser can’t decode ${c}`);
          decoder.configure(cfg);
        }
        continue;
      }
      clock.arrived(us, performance.timeOrigin + performance.now());
      let chunk = data;
      if (isKey && config) { chunk = new Uint8Array(config.length + data.length); chunk.set(config); chunk.set(data, config.length); }
      decoder.decode(new EncodedVideoChunk({ type: isKey ? 'key' : 'delta', timestamp: us, data: chunk }));
    }
    if (!abort.signal.aborted) postMessage({ type: 'ended' });
  } catch (e) {
    if (!abort.signal.aborted) { if (opened) postMessage({ type: 'ended' }); else fail('stream', `The phone’s video couldn’t be read (${e.message}).`); }
  } finally {
    if (decoder && decoder.state !== 'closed') decoder.close();
    decoder = null; abort.abort();
  }
}

onmessage = ({ data }) => {
  if (data.type === 'open') open(data.url);
  else if (data.type === 'done') out = Math.max(0, out - 1);
};
