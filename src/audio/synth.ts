import { clamp, rng } from '../core/math';

export type Ctx = BaseAudioContext;
export interface ToneOpt { t?: number; type?: OscillatorType; to?: number; attack?: number; pan?: number; lp?: number; curve?: number }

/** Small toolbox of synthesized sound: there are no recordings in the game. */
export class Synth {
  readonly white: AudioBuffer;
  readonly brown: AudioBuffer;
  /** room for bells, far birds and music */
  readonly hall: ConvolverNode;
  private pulse: PeriodicWave;
  private thump: PeriodicWave;

  constructor(readonly c: Ctx, readonly out: AudioNode) {
    const sr = c.sampleRate, n = sr * 3, r = rng(11);
    this.white = c.createBuffer(1, n, sr);
    this.brown = c.createBuffer(1, n, sr);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0);
    let l = 0;
    for (let i = 0; i < n; i++) { w[i] = r() * 2 - 1; l = (l + 0.024 * w[i]) / 1.024; b[i] = l * 3.4; }
    this.seam(w);
    this.seam(b);
    this.hall = c.createConvolver();
    const len = Math.floor(sr * 2.6), ir = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let p = 0; for (let i = 0; i < len; i++) { const t = i / len, k = 0.12 + 0.6 * (1 - t); p += (r() * 2 - 1 - p) * k; d[i] = p * Math.pow(1 - t, 3.2) * 0.5; } }
    this.hall.buffer = ir;
    this.hall.connect(out);
    const wave = (h: number[]) => c.createPeriodicWave(new Float32Array(h.length), new Float32Array(h));
    this.pulse = wave([0, 0.32, 1, 0.22, 0.62, 0.16, 0.36, 0.1, 0.24, 0.07, 0.16, 0.05, 0.1]); // four strokes, uneven cylinders
    this.thump = wave([0, 1, 0.75, 0.55, 0.42, 0.3, 0.24, 0.18, 0.12, 0.1, 0.07]); // two strokes and singles
  }
  /** fades the end of a noise buffer into its beginning, so that loops are seamless */
  private seam(d: Float32Array) { const k = 4096, n = d.length; for (let i = 0; i < k; i++) { const a = i / k; d[n - k + i] = d[n - k + i] * (1 - a) + d[i] * a * 0.999; } }

  gain(v: number, to: AudioNode = this.out): GainNode { const g = this.c.createGain(); g.gain.value = v; g.connect(to); return g; }
  filter(type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode { const b = this.c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }
  private panned(p: number | undefined, to: AudioNode): AudioNode {
    if (!p) return to;
    const n = this.c.createStereoPanner();
    n.pan.value = clamp(p, -1, 1);
    n.connect(to);
    return n;
  }
  /** an endless noise layer whose gain and filter the game moves */
  loop(buf: AudioBuffer, type: BiquadFilterType, f: number, q: number, to: AudioNode = this.out, rate = 1) {
    const g = this.gain(0, to), fl = this.filter(type, f, q, g), s = this.c.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(fl);
    s.start(0, (f * 0.017) % 2.5);
    return { g: g.gain, f: fl.frequency, src: s };
  }
  tone(f: number, dur: number, vol: number, o: ToneOpt = {}, to: AudioNode = this.out) {
    const c = this.c, t = c.currentTime + (o.t ?? 0), s = c.createOscillator(), g = c.createGain(), a = o.attack ?? 0.004;
    s.type = o.type ?? 'sine';
    s.frequency.setValueAtTime(f, t);
    if (o.to) s.frequency.exponentialRampToValueAtTime(Math.max(10, o.to), t + dur * (o.curve ?? 1));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
    let d = this.panned(o.pan, to);
    if (o.lp) d = this.filter('lowpass', o.lp, 0.6, d);
    s.connect(g).connect(d);
    s.start(t);
    s.stop(t + dur + 0.03);
  }
  burst(type: BiquadFilterType, f: number, q: number, dur: number, vol: number, o: { t?: number; to?: number; attack?: number; pan?: number; brown?: boolean } = {}, to: AudioNode = this.out) {
    const c = this.c, t = c.currentTime + (o.t ?? 0), s = c.createBufferSource(), g = c.createGain(), fl = c.createBiquadFilter(), a = o.attack ?? 0.002;
    s.buffer = o.brown ? this.brown : this.white;
    s.loop = true;
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    if (o.to) fl.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
    s.connect(fl).connect(g).connect(this.panned(o.pan, to));
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.03);
  }
  /** plucked string / soft piano */
  pluck(f: number, vol: number, dur = 1.6, t = 0, to: AudioNode = this.out, bright = 1) {
    this.tone(f, dur, vol, { t, type: 'triangle', lp: Math.min(9000, f * (3 + 3 * bright)), attack: 0.006 }, to);
    this.tone(f * 2.003, dur * 0.55, vol * 0.28 * bright, { t, attack: 0.003 }, to);
    this.tone(f * 3.01, dur * 0.3, vol * 0.1 * bright, { t, attack: 0.002 }, to);
  }
  bell(f: number, vol: number, dur: number, t = 0, pan = 0, to: AudioNode = this.out) {
    for (const [k, v, d] of [[0.5, 0.5, 1], [1, 0.8, 0.8], [1.19, 0.5, 0.62], [1.5, 0.32, 0.5], [2, 0.55, 0.42], [2.52, 0.22, 0.3], [3.02, 0.18, 0.22], [4.1, 0.1, 0.12]]) this.tone(f * k, dur * d, vol * v, { t, pan, attack: 0.005 }, to);
  }
  engineWave(two: boolean) { return two ? this.thump : this.pulse; }

  /** two seconds of chirping insects, looped at night */
  crickets(): AudioBuffer {
    const sr = this.c.sampleRate, b = this.c.createBuffer(2, sr * 4, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch), r = rng(31 + ch);
      for (let k = 0; k < 5; k++) {
        const f = 3900 + r() * 1300, per = 0.5 + r() * 0.5, off = r() * per, vol = 0.05 + r() * 0.08, n = Math.floor(4 / per);
        for (let i = 0; i < n; i++) for (let p = 0; p < 3 + (k % 2); p++) {
          const s0 = Math.floor((off + (i * 4) / n + p * 0.045) * sr), L = Math.floor(0.028 * sr);
          for (let j = 0; j < L; j++) d[(s0 + j) % d.length] += Math.sin((6.2832 * f * j) / sr) * Math.sin((Math.PI * j) / L) ** 2 * vol;
        }
      }
    }
    return b;
  }
  frogs(): AudioBuffer {
    const sr = this.c.sampleRate, b = this.c.createBuffer(2, sr * 6, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch), r = rng(71 + ch);
      for (let k = 0; k < 14; k++) {
        const s0 = Math.floor(r() * 6 * sr), f = 420 + r() * 700, n = 3 + Math.floor(r() * 5), vol = 0.06 + r() * 0.12;
        for (let p = 0; p < n; p++) { const L = Math.floor(0.09 * sr), q = s0 + Math.floor(p * 0.17 * sr); for (let j = 0; j < L; j++) { const e = Math.sin((Math.PI * j) / L), ph = (6.2832 * f * (1 + 0.25 * (j / L)) * j) / sr; d[(q + j) % d.length] += Math.sin(ph) * (0.5 + 0.5 * Math.sin((6.2832 * 62 * j) / sr)) * e * vol; } }
      }
    }
    return b;
  }
  /** people talking in the background, never a word */
  murmur(): AudioBuffer {
    const sr = this.c.sampleRate, b = this.c.createBuffer(2, sr * 8, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch), r = rng(91 + ch);
      for (let k = 0; k < 90; k++) {
        const s0 = Math.floor(r() * 8 * sr), f0 = r() < 0.5 ? 105 + r() * 45 : 185 + r() * 60, L = Math.floor((0.09 + r() * 0.16) * sr), F1 = 320 + r() * 480, F2 = 950 + r() * 1200, vol = 0.02 + r() * 0.05, slope = 0.85 + r() * 0.3;
        for (let j = 0; j < L; j++) {
          const e = Math.sin((Math.PI * j) / L) ** 0.7, f = f0 * (1 + ((slope - 1) * j) / L);
          let s = 0;
          for (let h = 1; h < 16; h++) { const q = f * h, a = 1 / (1 + ((q - F1) / 120) ** 2) + 0.5 / (1 + ((q - F2) / 190) ** 2); s += Math.sin((6.2832 * q * j) / sr) * a; }
          d[(s0 + j) % d.length] += s * e * vol;
        }
      }
    }
    return b;
  }
}
