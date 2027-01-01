// Microphone audio as 16 kHz mono chunks for the live preview. Resampler from tinyasr's demo page (Apache-2.0).
registerProcessor("pcm", class extends AudioWorkletProcessor {
  constructor() { super(); this.r = sampleRate / 16000; this.t = 0; this.p = 0; this.q = 0; this.o = []; }
  process(inputs) {
    const ch = inputs[0]; if (!ch[0]) return true;
    const r = this.r, n = ch[0].length, x = new Float32Array(n), c = new Float32Array(n);
    for (const one of ch) for (let j = 0; j < n; j++) c[j] += one[j] / ch.length;
    for (let j = 0; j < n; j++) { const a = j > 0 ? c[j - 1] : this.p, d = j + 1 < n ? c[j + 1] : c[j]; x[j] = r >= 2 ? (a + c[j] + d) / 3 : c[j]; }
    let t = this.t;
    while (t < n - 1) { const k = Math.floor(t), a = k < 0 ? this.q : x[k]; this.o.push(a + (x[k + 1] - a) * (t - k)); t += r; }
    this.t = t - n; this.p = c[n - 1]; this.q = x[n - 1];
    if (this.o.length >= 3200) { const o = Float32Array.from(this.o); this.o = []; this.port.postMessage(o, [o.buffer]); }
    return true;
  }
});
