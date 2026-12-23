import { rng } from '../core/math';
import type { Synth } from './synth';

/** Original generative score: calm plucked phrases with long pauses, a steady pulse for races, slower and darker at night. */
export class Music {
  private next = 0;
  private step = 0;
  private until = 0;
  private rest = 6;
  private r = rng(1);
  private mode = '';
  private motif: number[] = [];
  playing = false;

  constructor(private s: Synth, private to: AudioNode, private wet: AudioNode) {}

  private f(deg: number, root: number, scale: number[]) { const n = scale.length, o = Math.floor(deg / n); return root * 2 ** ((scale[((deg % n) + n) % n] + 12 * o) / 12); }
  /** called every few frames, plans the notes of the next moments */
  update(dt: number, mood: 'menu' | 'day' | 'night' | 'race' | 'off') {
    const now = this.s.c.currentTime;
    if (mood !== this.mode) {
      const cut = mood === 'race' || this.mode === 'race' || mood === 'off';
      this.mode = mood;
      if (cut) { this.playing = false; this.rest = mood === 'race' ? 0.1 : 20; }
      if (mood === 'menu') this.rest = Math.min(this.rest, 0.8);
    }
    if (mood === 'off') return;
    if (!this.playing) {
      if ((this.rest -= dt) > 0) return;
      this.playing = true;
      this.step = 0;
      this.next = now + 0.15;
      this.until = mood === 'race' || mood === 'menu' ? 1e9 : now + 95 + Math.random() * 60;
      this.r = rng(Math.floor(Math.random() * 1e6));
      this.motif = Array.from({ length: 8 }, () => Math.floor(this.r() * 5));
    }
    if (this.next < now - 1) this.next = now + 0.05; // after the tab was asleep
    while (this.next < now + 0.35) {
      this.play(this.next - now, mood);
      this.next += mood === 'race' ? 60 / 124 / 2 : mood === 'night' ? 60 / 62 / 2 : 60 / 78 / 2;
      if (this.step++ % 32 === 31 && this.next > this.until) { this.playing = false; this.rest = 70 + Math.random() * 110; return; }
    }
  }
  private play(t: number, mood: string) {
    const { s } = this, i = this.step, r = this.r, bar = Math.floor(i / 8) % 4, b = i % 8;
    if (mood === 'race') {
      const root = 55 * 2 ** ([0, -4, 3, -2][bar] / 12), sc = [0, 3, 5, 7, 10];
      s.tone(b % 2 ? root * 2 : root, 0.2, 0.2, { t, type: 'sawtooth', lp: 420 }, this.to);
      if (b % 4 === 0) s.tone(120, 0.18, 0.34, { t, to: 44 }, this.to);
      if (b % 4 === 2) s.burst('highpass', 1800, 0.6, 0.11, 0.1, { t }, this.to);
      s.burst('highpass', 7500, 0.6, 0.035, b % 2 ? 0.045 : 0.025, { t }, this.to);
      if (r() < 0.42) s.pluck(this.f(this.motif[b] + (bar === 3 ? 2 : 0), root * 8, sc), 0.075, 0.35, t, this.wet, 1.6);
      return;
    }
    const night = mood === 'night', sc = night ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9], root = night ? 220 : 293.66 / 2, ch = night ? [0, -4, 3, -2] : [0, -3, 5, 7], base = root * 2 ** (ch[bar] / 12);
    if (b === 0) {
      s.tone(base / 2, 3.2, 0.12, { t, type: 'triangle', attack: 0.05, lp: 500 }, this.to);
      for (const k of night || ch[bar] === -3 ? [0, 3, 7] : [0, 4, 7]) s.tone(base * 2 ** (k / 12), 60 / (night ? 62 : 78) * 4.1, 0.026, { t, type: 'sawtooth', attack: 0.9, lp: 700 }, this.wet);
    }
    // the motif returns with small changes, so that phrases feel composed
    const second = Math.floor(i / 32) % 2, on = b % 2 === 0 ? 0.78 : 0.34;
    if (r() < on * (night ? 0.6 : 1)) {
      const deg = this.motif[(b + (second ? bar : 0)) % 8] + (r() < 0.18 ? 1 : 0) + (bar === 2 ? 2 : 0);
      s.pluck(this.f(deg, root * 2, sc), 0.1 * (b === 0 ? 1.2 : 0.85) * (0.8 + r() * 0.4), 1.9, t, this.wet, night ? 0.6 : 1);
    }
    if (b === 4 && r() < 0.6) s.pluck(base, 0.07, 1.5, t, this.to, 0.5);
  }
}
