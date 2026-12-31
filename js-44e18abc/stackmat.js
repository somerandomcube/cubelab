// A Stackmat (or any speed timer with a data port) plugged into the microphone jack.
//
// The timer says its state about ten times a second as an RS-232 signal of 1200 baud: a letter, the digits, a
// checksum (64 + the sum of the digits) and a line end. Older ones send hundredths (5 digits), newer ones thousandths (6).
//   I reset · A ready to start · L R C hands on it · (space) running · S stopped
// The time comes from the timer itself, so a slow computer or a delay in the sound card changes nothing.

const BAUD = 1200, LETTERS = 'IALRCS ';

/** One way round of reading the signal as bytes: start bit, 8 bits with the lowest first, stop bit. */
class Bytes {
  constructor(bit, mark, onByte) { Object.assign(this, { bit, mark, onByte, n: -1, k: 0, v: 0 }); }
  step(level, changed) {
    if (this.n < 0) { if (changed && level !== this.mark) { this.n = 0; this.k = 0; this.v = 0; } return; }
    if (++this.n < (this.k + 0.5) * this.bit) return;
    const one = level === this.mark;
    if (this.k === 0) { if (one) { this.n = -1; return; } }
    else if (this.k <= 8) { if (one) this.v |= 1 << (this.k - 1); }
    else { this.n = -1; if (one) this.onByte(this.v); return; }
    this.k++;
  }
}

/** The last bytes as a message { status, ms, digits }, or null. */
export function parsePacket(b) {
  const end = (c) => c === 10 || c === 13;
  if (b.length < 9 || !end(b.at(-1)) || !end(b.at(-2))) return null;
  for (const len of [10, 9]) {
    if (b.length < len) continue;
    const p = b.slice(-len), d = p.slice(1, len - 3).map((c) => c - 48);
    if (!LETTERS.includes(String.fromCharCode(p[0])) || d.some((x) => x < 0 || x > 9) || d[1] > 5) continue;
    if (p[len - 3] !== 64 + d.reduce((a, x) => a + x, 0)) continue;
    return { status: String.fromCharCode(p[0]), ms: d[0] * 60000 + d[1] * 10000 + d[2] * 1000 + d[3] * 100 + d[4] * 10 + (d[5] || 0), digits: d.length };
  }
  return null;
}

/** Sound samples → messages. Works for both ways the plug can be wired, any loudness, and sound cards that let a level sink back to zero. */
export class Decoder {
  constructor(rate, onPacket) {
    const bit = rate / BAUD;
    // looks at jumps, not at levels: the jump stays the same however far the level has sunk
    this.gap = Math.max(2, Math.round(bit * 0.4)); this.past = new Float32Array(this.gap); this.at = 0;
    this.big = 0; this.keep = 0.5 ** (1 / rate); // the usual size of a jump, halves in a second
    this.level = 1;
    const reader = (mark) => { const buf = []; return new Bytes(bit, mark, (v) => { buf.push(v); if (buf.length > 10) buf.shift(); const p = parsePacket(buf); if (p) { buf.length = 0; onPacket(p); } }); };
    this.ways = [reader(1), reader(0)];
  }
  feed(samples) {
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i], jump = x - this.past[this.at], size = Math.abs(jump); this.past[this.at] = x; this.at = (this.at + 1) % this.gap;
      this.big = Math.max(size, this.big * this.keep);
      let changed = false;
      if (size > Math.max(0.004, this.big * 0.45)) { const l = jump > 0 ? 1 : 0; changed = l !== this.level; this.level = l; }
      this.ways[0].step(this.level, changed); this.ways[1].step(this.level, changed);
    }
  }
}

/** Messages → what a stopwatch needs: on.start(ms), on.time(ms), on.stop(ms), on.reset(), on.hands('ready' | 'on' | ''). */
export class Reader {
  constructor(on) { this.on = on; this.last = null; this.same = 0; this.run = false; this.known = false; this.hand = ''; }
  /** forget the solve that is running: the next one counts again */
  skip() { this.run = false; this.known = false; }
  packet(p) {
    const { on, last } = this, more = !!last && p.ms > last.ms;
    this.same = last && p.ms === last.ms ? this.same + 1 : 0; this.last = p;
    // a hand on a running timer changes its letter, so then the time that goes on decides
    const moving = p.status === ' ' ? this.same < 3 : 'LRCA'.includes(p.status) && more;
    if (this.run) {
      if (moving) on.time(p.ms);
      else if (p.ms === 0) { this.run = false; on.reset(); }
      else if (p.status === 'S' || this.same >= 2) { this.run = false; on.stop(p.ms); }
    } else if (moving) {
      if (this.known) { this.run = true; this.hand = ''; on.start(p.ms); } // else: it was already running when we came in
    } else if (p.ms === 0 || p.status === 'S') this.known = true;
    if (this.run) return;
    const hand = p.ms || moving ? '' : p.status === 'A' ? 'ready' : p.status === 'C' ? 'on' : '';
    if (hand !== this.hand) { this.hand = hand; on.hands(hand); }
  }
}

/**
 * Listen to a microphone input. on: the calls of Reader, and on.state('signal' | 'silent' | 'asleep' | 'gone').
 * @returns {{ close(), skip(), device: string }}  @throws what getUserMedia throws (no permission, no microphone)
 */
export async function openStackmat(on, device = '') {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no microphone here');
  const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, get = (audio) => navigator.mediaDevices.getUserMedia({ audio });
  const stream = await (device ? get({ ...plain, deviceId: { exact: device } }).catch((e) => { if (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError') throw e; return get(plain); }) : get(plain));
  const ctx = new AudioContext(), track = stream.getAudioTracks()[0];
  let closed = false, heard = 0, state = '', clock = 0;
  const say = (s) => { if (s !== state && !closed) { state = s; on.state(s); } };
  const wake = () => { ctx.resume().catch(() => {}); };
  const close = () => { closed = true; clearInterval(clock); removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
  try {
    await ctx.audioWorklet.addModule(new URL('./stackmat-tap.js', import.meta.url));
    const reader = new Reader(on), decoder = new Decoder(ctx.sampleRate, (p) => { if (closed) return; heard = performance.now(); say('signal'); reader.packet(p); });
    const tap = new AudioWorkletNode(ctx, 'stackmat-tap'); // its output is silence; without one some browsers never run it
    tap.port.onmessage = ({ data }) => decoder.feed(data);
    ctx.createMediaStreamSource(stream).connect(tap).connect(ctx.destination);
    addEventListener('pointerdown', wake); addEventListener('keydown', wake); // a browser may want a click before it plays or listens
    track.onended = () => { say('gone'); close(); };
    clock = setInterval(() => { if (ctx.state === 'suspended') { wake(); say('asleep'); } else if (performance.now() - heard > 1200) say('silent'); }, 300);
    return { close, skip: () => reader.skip(), device: track.getSettings?.().deviceId || '' };
  } catch (e) { close(); throw e; }
}

/** The microphone inputs of this computer; they only have names once the microphone was allowed. */
export async function inputs() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId); } catch { return []; }
}
