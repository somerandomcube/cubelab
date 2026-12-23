// Runs in the browser's sound thread: hands the microphone's samples to js/stackmat.js, 1024 at a time.
registerProcessor('stackmat-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process([input]) {
    const x = input[0];
    if (x) for (let i = 0; i < x.length; i++) { this.buf[this.n++] = x[i]; if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.n = 0; } }
    return true;
  }
});
