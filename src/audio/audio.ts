import { clamp, hash2, lerp, smooth } from '../core/math';
import type { Agent } from '../entities/traffic';
import type { Vehicle } from '../entities/vehicles';
import { Ball } from '../game/ball';
import type { Game } from '../game/game';
import type { Person } from '../npc/people';
import { Cover } from '../world/cover';
import { groundUniforms } from '../world/ground';
import { LANDMARKS } from '../world/landmarks';
import { Engine } from './engine';
import { Music } from './music';
import { type Ctx, Synth } from './synth';

const HARD = new Set<number>([Cover.road, Cover.plaza, Cover.parking, Cover.industrial]);
const LEAFY = new Set<number>([Cover.forest, Cover.scrub]);
const TALKY = new Set(['cafe', 'restaurant', 'pub', 'fastfood', 'culture', 'hotel', 'school']);
const HUM = new Set(['grocery', 'bakery', 'fastfood', 'florist', 'fuel', 'tobacco', 'cafe', 'pub']);
const VOWELS = [[730, 1090], [530, 1840], [390, 1990], [570, 840], [440, 1020], [300, 870]];

/** Everything you hear. Works silently until the browser allows sound after the first click or key. */
export class Audio {
  s: Synth | null = null;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private world!: GainNode; // outdoor sounds, muffled inside cars and houses
  private worldLp!: BiquadFilterNode;
  private fx!: GainNode;
  private ui_!: GainNode;
  private mus!: GainNode;
  private L!: Record<'wind' | 'rain' | 'drops' | 'roof' | 'town' | 'lake' | 'road' | 'air' | 'skid' | 'train' | 'rail' | 'crickets' | 'frogs' | 'murmur' | 'hum' | 'leaves', { g: AudioParam; f: AudioParam }>;
  private own!: Engine;
  private others: Engine[] = [];
  private music!: Music;
  private horn: { g: GainNode; o: OscillatorNode[] } | null = null;
  private vol = 0.7;
  private mvol = 0.35;
  private kind: string | null = null;
  private car: Vehicle | null = null;
  private t = 0;
  private tick = 0;
  private bird = 2;
  private far = 8;
  private churches: { x: number; z: number; f: number }[];
  private hour = -1;
  private clack = 0;
  private clickAcc = 0;

  constructor(private g: Game) {
    this.churches = LANDMARKS.filter((l) => ['refbia', 'annat', 'katbt'].includes(l.id)).map((l, i) => ({ x: l.x, z: l.z, f: [262, 220, 294][i % 3] }));
    const go = () => this.unlock();
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, go, { passive: true });
    document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest?.('button')) this.ui('tick'); });
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) void this.ctx.suspend(); else void this.ctx.resume(); });
    g.player.onStep = (w, run) => this.step(w, run);
    g.player.onLand = (v) => { if (v > 2.5) this.s?.burst('lowpass', 320, 0.8, 0.13, clamp(v / 16, 0.1, 0.5), {}, this.fx); };
    Ball.heard = (v) => this.bounce(v);
    g.traffic.onHonk = (x, z) => this.honk(x, z);
  }
  private unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume(); return; }
    const C = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!C) return;
    try { this.ctx = new C({ latencyHint: 'interactive' }); } catch { return; }
    this.build(this.ctx);
    void this.ctx.resume();
  }
  /** builds the whole graph; tests pass an offline context */
  build(c: Ctx) {
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.connect(c.destination);
    this.master = c.createGain();
    this.master.connect(comp);
    const s = (this.s = new Synth(c, this.master));
    this.worldLp = s.filter('lowpass', 20000, 0.5, this.master);
    this.world = s.gain(1, this.worldLp);
    this.fx = s.gain(1);
    this.ui_ = s.gain(0.8);
    this.mus = s.gain(0.35);
    const wet = s.gain(0.8, this.mus), send = s.gain(0.32, s.hall);
    this.mus.connect(send);
    const L = (b: AudioBuffer, type: BiquadFilterType, f: number, q: number, to: AudioNode = this.world) => s.loop(b, type, f, q, to);
    this.L = {
      wind: L(s.brown, 'bandpass', 320, 0.7), rain: L(s.white, 'highpass', 2600, 0.4), drops: L(s.white, 'bandpass', 900, 0.8), roof: L(s.white, 'bandpass', 620, 0.9, this.fx),
      town: L(s.brown, 'lowpass', 190, 0.4), lake: L(s.brown, 'bandpass', 520, 0.9), road: L(s.brown, 'lowpass', 420, 0.5, this.fx), air: L(s.white, 'bandpass', 700, 0.6, this.fx), skid: L(s.white, 'bandpass', 950, 5, this.fx),
      train: L(s.brown, 'lowpass', 520, 0.5), rail: L(s.white, 'bandpass', 2300, 3), crickets: L(s.crickets(), 'highpass', 1500, 0.3), frogs: L(s.frogs(), 'bandpass', 900, 0.4),
      murmur: L(s.murmur(), 'lowpass', 1500, 0.4, this.fx), hum: L(s.brown, 'bandpass', 104, 7, this.fx), leaves: L(s.white, 'bandpass', 4200, 0.7),
    };
    this.own = new Engine(s, this.fx);
    this.others = Array.from({ length: 4 }, () => new Engine(s, this.world));
    this.music = new Music(s, this.mus, wet);
    this.volume(this.vol, this.mvol);
  }
  volume(v: number, m: number) {
    this.vol = v;
    this.mvol = m;
    if (!this.s) return;
    const t = this.s.c.currentTime;
    this.master.gain.setTargetAtTime(v ** 1.5 * 2.1, t, 0.05);
    this.mus.gain.setTargetAtTime(m ** 1.3, t, 0.1);
  }

  // ------------------------------------------------------------------ one-shot sounds
  ui(name: string) {
    const s = this.s, o = this.ui_, f = this.fx;
    if (!s) return;
    switch (name) {
      case 'tick': s.burst('bandpass', 2300, 2, 0.035, 0.5, {}, o); break;
      case 'no': s.tone(196, 0.14, 0.13, { type: 'triangle' }, o); s.tone(156, 0.2, 0.13, { type: 'triangle', t: 0.11 }, o); break;
      case 'cash': s.tone(1318, 0.12, 0.09, { type: 'triangle' }, o); s.tone(1976, 0.4, 0.1, { type: 'triangle', t: 0.07 }, o); s.burst('highpass', 5200, 0.7, 0.09, 0.05, { t: 0.05 }, o); break;
      case 'eat': for (let i = 0; i < 3; i++) s.burst('bandpass', 1500 + 500 * Math.random(), 1.4, 0.07, 0.4, { t: i * 0.19 }, f); break;
      case 'pick': s.tone(520, 0.09, 0.1, { to: 780, type: 'triangle' }, o); s.burst('bandpass', 1900, 1, 0.05, 0.1, {}, f); break;
      case 'drop': s.burst('lowpass', 420, 1, 0.12, 0.45, {}, f); s.tone(180, 0.1, 0.16, { to: 90 }, f); break;
      case 'bell': s.bell(1560, 0.07, 1.1, 0, 0, f); s.bell(1560, 0.05, 0.9, 0.17, 0, f); break;
      case 'splash': s.burst('bandpass', 900, 0.7, 0.5, 0.34, { to: 2400, attack: 0.015 }, f); s.burst('lowpass', 500, 0.7, 0.22, 0.3, {}, f); break;
      case 'fuel': s.burst('lowpass', 900, 1.2, 1.3, 0.2, { attack: 0.12 }, f); s.tone(92, 1.2, 0.07, { type: 'sawtooth', lp: 260, attack: 0.1 }, f); s.burst('bandpass', 1700, 3, 0.05, 0.3, { t: 1.25 }, f); break;
      case 'knock': for (const t of [0, 0.17, 0.34]) { s.burst('bandpass', 420, 2.2, 0.07, 0.7, { t }, f); s.tone(190, 0.07, 0.2, { t, to: 120 }, f); } break;
      case 'phone': for (const t of [0, 0.42]) for (let i = 0; i < 4; i++) s.tone([1046, 1318, 1568, 1318][i], 0.12, 0.12, { t: t + i * 0.08, type: 'triangle' }, o); break;
      case 'stamp': s.burst('lowpass', 260, 1, 0.1, 0.8, {}, f); s.burst('bandpass', 1400, 1, 0.05, 0.2, {}, f); break;
      case 'good': [659, 784, 988].forEach((n, i) => s.pluck(n, 0.11, 0.6, i * 0.075, o)); break;
      case 'kick': s.burst('lowpass', 520, 0.9, 0.1, 0.7, {}, f); s.tone(160, 0.1, 0.35, { to: 70 }, f); break;
      case 'swish': s.burst('bandpass', 3200, 0.8, 0.28, 0.26, { to: 1500, attack: 0.03 }, f); break;
      case 'rim': s.tone(338, 0.5, 0.16, { type: 'triangle' }, f); s.tone(871, 0.3, 0.09, {}, f); s.burst('bandpass', 1200, 1, 0.06, 0.3, {}, f); break;
      case 'shutter': s.burst('bandpass', 3400, 1.6, 0.03, 0.4, {}, f); s.burst('bandpass', 2300, 1.6, 0.04, 0.36, { t: 0.075 }, f); break;
      case 'discover': [587, 740, 880, 1175].forEach((n, i) => s.pluck(n, 0.12, 1.5, i * 0.11, this.mus.gain.value > 0.05 ? this.ui_ : o)); break;
      case 'wrench': for (let i = 0; i < 6; i++) s.burst('bandpass', 2700, 6, 0.03, 0.4, { t: i * 0.055 }, f); s.tone(840, 0.14, 0.08, { t: 0.34, type: 'square', lp: 2200 }, f); break;
      case 'beep': s.tone(660, 0.22, 0.16, { type: 'triangle' }, o); break;
      case 'go': s.tone(1320, 0.6, 0.18, { type: 'triangle' }, o); break;
      case 'gate': s.tone(880, 0.1, 0.12, { type: 'triangle' }, o); s.tone(1318, 0.2, 0.12, { type: 'triangle', t: 0.07 }, o); break;
      case 'mission': [392, 587, 784].forEach((n, i) => s.pluck(n, 0.13, 1.4, i * 0.13, o)); break;
      case 'fanfare': [[523, 0], [659, 0.13], [784, 0.26], [1046, 0.42], [784, 0.42], [659, 0.42]].forEach(([n, t]) => s.pluck(n, 0.12, 1.7, t, o, 1.4)); break;
      case 'bark': this.bark(0, 0.5); break;
    }
  }
  private bark(pan: number, v: number, to: AudioNode = this.fx) {
    const s = this.s;
    if (!s) return;
    const f = 380 + Math.random() * 160;
    for (let i = 0; i < 2 + (Math.random() < 0.4 ? 1 : 0); i++) { const t = i * (0.24 + Math.random() * 0.06); s.tone(f, 0.13, v * 0.4, { t, to: f * 0.55, type: 'sawtooth', lp: 1500, pan, attack: 0.012 }, to); s.burst('bandpass', 900, 1.4, 0.12, v * 0.5, { t, pan, attack: 0.01 }, to); }
  }
  door(open: boolean) {
    const s = this.s;
    if (!s) return;
    if (open) { s.burst('bandpass', 1900, 3, 0.035, 0.35, {}, this.fx); s.burst('lowpass', 480, 0.8, 0.22, 0.2, { t: 0.04, attack: 0.05 }, this.fx); } else { s.burst('lowpass', 380, 0.9, 0.16, 0.8, {}, this.fx); s.tone(105, 0.14, 0.4, { to: 58 }, this.fx); s.burst('bandpass', 1700, 2, 0.04, 0.25, {}, this.fx); }
  }
  crash(n: number) {
    const s = this.s, v = clamp(n / 12, 0.08, 1);
    if (!s || n < 0.7) return;
    s.burst('lowpass', 700 + 900 * v, 0.7, 0.18 + 0.3 * v, v, {}, this.fx);
    s.tone(90, 0.2, 0.6 * v, { to: 42 }, this.fx);
    if (v > 0.35) for (let i = 0; i < 7; i++) s.burst('bandpass', 2200 + Math.random() * 3600, 5, 0.12, 0.3 * v * Math.random(), { t: 0.03 + Math.random() * 0.35 }, this.fx);
  }
  bounce(v: number) { const s = this.s; if (!s) return; const k = clamp(v / 8, 0.05, 1); s.tone(150, 0.1, 0.4 * k, { to: 78 }, this.fx); s.burst('lowpass', 700, 1, 0.06, 0.4 * k, {}, this.fx); }
  thunder(v: number) {
    const s = this.s, k = clamp(v, 0.15, 1);
    if (!s) return;
    if (k > 0.6) s.burst('bandpass', 1500, 0.5, 0.35, 0.4 * k, { to: 300 }, this.world);
    for (let i = 0; i < 5; i++) s.burst('lowpass', 210 - i * 22, 0.6, 1.3 + i * 0.5, 0.95 * k * (1 - i * 0.14), { t: i * (0.24 + Math.random() * 0.25), attack: 0.06 + i * 0.08, brown: true, pan: Math.random() - 0.5 }, this.world);
  }
  /** Wordless speech: vowels in the pitch and rhythm of the person. */
  voice(p: Person) {
    const s = this.s;
    if (!s) return;
    const c = s.c, base = p.age < 14 ? 285 : p.female ? 205 - Math.max(0, p.age - 55) * 0.6 : 118 + Math.max(0, p.age - 60) * 0.7, f0 = base * (0.92 + 0.16 * hash2(p.n, 3)), slow = p.age > 66 ? 1.3 : p.persona === 'chatty' ? 0.82 : 1, n = 4 + Math.floor(Math.random() * 5), ask = Math.random() < 0.3;
    const out = s.gain(0.42, this.fx);
    let t = c.currentTime + 0.05;
    for (let i = 0; i < n; i++) {
      const d = (0.09 + Math.random() * 0.07) * slow, [a, b] = VOWELS[Math.floor(Math.random() * VOWELS.length)], k = p.female || p.age < 14 ? 1.16 : 1, o = c.createOscillator(), g = c.createGain(), l = i / n, pitch = f0 * (1.09 - 0.17 * l + (ask && i > n - 3 ? 0.24 : 0)) * (0.96 + Math.random() * 0.08);
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(pitch * 1.03, t);
      o.frequency.linearRampToValueAtTime(pitch * 0.96, t + d);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.55, t + 0.02);
      g.gain.setValueAtTime(0.55, t + d * 0.6);
      g.gain.linearRampToValueAtTime(0, t + d);
      g.connect(s.filter('bandpass', a * k, 6, out));
      g.connect(s.filter('bandpass', b * k, 9, s.gain(0.5, out)));
      o.connect(g);
      o.start(t);
      o.stop(t + d + 0.02);
      if (Math.random() < 0.45) s.burst('bandpass', 2600 + Math.random() * 2200, 1.5, 0.035, 0.05, { t: t - c.currentTime }, this.fx);
      t += d + (Math.random() < 0.16 ? 0.1 : 0.016);
    }
  }
  /** an own little waltz */
  piano() {
    const s = this.s;
    if (!s) return;
    const m = [[659, 0], [784, 1], [988, 2], [880, 3], [784, 4.5], [740, 5], [784, 6], [659, 7], [587, 8], [659, 9], [494, 10.5], [587, 11], [523, 12], [659, 13], [784, 14], [740, 15], [587, 16], [494, 17], [659, 18]], b = [164.8, 220, 196, 146.8, 130.8, 123.5, 164.8];
    for (const [f, t] of m) s.pluck(f, 0.17, 1.7, t * 0.36, this.fx, 0.9);
    b.forEach((f, i) => { s.pluck(f, 0.15, 1.9, i * 3 * 0.36, this.fx, 0.5); for (const k of [1, 2]) s.pluck(f * 2 * (k === 1 ? 1.189 : 1.498), 0.06, 0.8, (i * 3 + k) * 0.36, this.fx, 0.5); });
  }
  private step(w: string, run: boolean) {
    const s = this.s, g = this.g;
    if (!s) return;
    const v = run ? 1 : 0.6, r = 0.88 + Math.random() * 0.24, o = this.fx;
    if (w === 'splash') return this.ui('splash');
    if (w === 'water') return s.burst('bandpass', 700 * r, 0.8, 0.3, 0.16, { to: 1500, attack: 0.05 }, o);
    if (g.indoor.inside) { s.burst('lowpass', 480 * r, 1.1, 0.06, 0.3 * v, {}, o); return s.tone(128 * r, 0.05, 0.12 * v, { to: 90 }, o); }
    const p = g.player.pos, c = g.map.coverAt(p.x, p.z), hi = p.y - g.map.height(p.x, p.z) > 0.45;
    if (!hi && groundUniforms.uSnow.value > 0.3) { s.burst('bandpass', 2300 * r, 0.9, 0.11, 0.2 * v, { attack: 0.018 }, o); return s.burst('bandpass', 900 * r, 1.2, 0.1, 0.16 * v, { t: 0.04 }, o); }
    if (hi) { s.burst('bandpass', 330 * r, 1.6, 0.08, 0.5 * v, {}, o); s.tone(150 * r, 0.07, 0.16 * v, { to: 100 }, o); } else if (HARD.has(c)) { s.burst('bandpass', 1300 * r, 0.9, 0.04, 0.2 * v, {}, o); s.burst('lowpass', 300, 1, 0.05, 0.3 * v, {}, o); } else if (LEAFY.has(c)) { s.burst('bandpass', 3400 * r, 0.8, 0.13, 0.12 * v, { attack: 0.02 }, o); s.burst('lowpass', 380, 0.9, 0.07, 0.22 * v, {}, o); if (Math.random() < 0.08) s.burst('bandpass', 2100, 4, 0.03, 0.3, { t: 0.02 }, o); } else if (c === Cover.path || c === Cover.rock || c === Cover.ballast || c === Cover.sand || c === Cover.construction) { s.burst('bandpass', 2500 * r, 1, 0.08, 0.17 * v, { attack: 0.008 }, o); s.burst('bandpass', 1200 * r, 1.2, 0.05, 0.13 * v, { t: 0.03 }, o); } else s.burst('bandpass', 1500 * r, 0.6, 0.1, 0.11 * v, { attack: 0.018 }, o);
    if (groundUniforms.uWet.value > 0.4) s.burst('bandpass', 1900 * r, 0.8, 0.12, 0.1 * v, { t: 0.02, attack: 0.02 }, o);
  }

  // ------------------------------------------------------------------ vehicles
  startEngine(v: Vehicle) {
    this.car = v;
    const s = this.s;
    if (!s || !v.spec.fuel) return;
    for (let i = 0; i < 4; i++) s.tone(118 + (i % 2) * 14, 0.09, 0.15, { t: i * 0.085, type: 'sawtooth', lp: 900 }, this.fx);
  }
  stopEngine() { this.car = null; if (this.s) this.own.off(); }
  private horns(v: Vehicle, on: boolean) {
    const s = this.s!, c = s.c;
    if (!v.spec.fuel) { if (on && this.g.input.hit('horn')) { s.bell(2350, 0.09, 0.8, 0, 0, this.fx); s.bell(2350, 0.08, 0.9, 0.13, 0, this.fx); } return; }
    if (on && !this.horn) {
      const g = s.gain(0, this.fx), lp = s.filter('lowpass', 2300, 0.8, g), k = v.spec.kind;
      const o = (k === 'bus' || k === 'van' ? [311, 370] : k === 'moto' || k === 'scooter' ? [520, 526] : k === 'retro' ? [349, 440] : [415, 523]).map((f) => { const q = c.createOscillator(); q.type = 'sawtooth'; q.frequency.value = f; q.connect(lp); q.start(); return q; });
      g.gain.setTargetAtTime(0.16, c.currentTime, 0.012);
      this.horn = { g, o };
    } else if (!on && this.horn) { const h = this.horn; this.horn = null; h.g.gain.setTargetAtTime(0, c.currentTime, 0.025); for (const o of h.o) o.stop(c.currentTime + 0.25); }
  }
  private honk(x: number, z: number) {
    const s = this.s, [d, p] = this.rel(x, z), v = 0.16 / (1 + (d / 14) ** 2);
    if (!s || v < 0.004) return;
    for (const f of [410, 517]) s.tone(f, 0.42, v, { type: 'sawtooth', lp: 1900, pan: p, attack: 0.02 }, this.world);
  }
  /** distance and stereo position relative to the camera */
  private rel(x: number, z: number): [number, number] {
    const w = this.g.worldPos(), dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz), y = this.g.rig.yaw;
    return [d, d < 1 ? 0 : ((dx * -Math.cos(y) + dz * Math.sin(y)) / d) * Math.min(1, d / 8) * 0.8];
  }
  room(kind: string | null) { this.kind = kind; }

  // ------------------------------------------------------------------ birds and distant life
  private call(night: number, season: string, shade: number) {
    const s = this.s!, w = this.world, r = Math.random, pan = r() * 1.6 - 0.8, v = 0.016 + r() * 0.035, k = r();
    if (night > 0.7) { if (shade > 0.25 && k < 0.35) { for (const [t, d] of [[0, 0.42], [0.85, 0.16], [1.1, 0.7]]) s.tone(392, d, 0.028, { t, to: 372, pan, attack: 0.06 }, s.hall); } return; } // tawny owl
    if (k < 0.3) { const n = 2 + Math.floor(r() * 4), f = 3600 + r() * 1300; for (let i = 0; i < n; i++) s.tone(f, 0.055, v, { t: i * (0.13 + r() * 0.05), to: f * 0.72, pan }, w); } // house sparrow
    else if (k < 0.5) { const f = 4100 + r() * 500, n = 3 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { s.tone(f, 0.1, v, { t: i * 0.29, pan, attack: 0.015 }, w); s.tone(f * 0.77, 0.12, v * 0.9, { t: i * 0.29 + 0.13, pan, attack: 0.015 }, w); } } // great tit
    else if (k < 0.72) { let t = 0; for (let i = 0; i < 5 + r() * 4; i++) { const f = 1700 + r() * 1300, d = 0.1 + r() * 0.16; s.tone(f, d, v * 0.9, { t, to: f * (0.8 + r() * 0.45), pan, attack: 0.02 }, w); t += d + 0.02 + r() * 0.06; } } // blackbird
    else if (k < 0.86) { for (const t of [0, 0.36, 0.95]) s.tone(t === 0.36 ? 520 : 455, t === 0.36 ? 0.5 : 0.3, v * 1.1, { t, pan, attack: 0.06, to: 440 }, w); } // collared dove
    else if ((season === 'spring' || season === 'summer') && shade > 0.3) for (let i = 0; i < 2 + r() * 3; i++) { s.tone(690, 0.2, 0.028, { t: i * 1.15, to: 660, pan, attack: 0.03 }, s.hall); s.tone(545, 0.3, 0.028, { t: i * 1.15 + 0.38, to: 530, pan, attack: 0.03 }, s.hall); } // cuckoo
    else { const f = 5200 + r() * 900; for (let i = 0; i < 9; i++) s.tone(f - i * 160, 0.05, v * 0.7, { t: i * 0.062, to: f * 0.86, pan }, w); } // chaffinch
  }

  /** once per frame */
  update(dt: number) {
    const s = this.s, g = this.g;
    if (!s) return;
    const inside = !!g.indoor.inside, S = g.S, live = g.playing && !g.paused, menu = g.inMenu, w = g.worldPos(), v = g.driving.v && g.driving.phase === 'driving' ? g.driving.v : null;
    this.t += dt;
    if (live && !g.dialog.open) { if (v) this.horns(v, g.input.held('horn')); else if (this.horn) this.horns(this.car ?? g.vehicles.list[0], false); } else if (this.horn) this.horns(this.car ?? g.vehicles.list[0], false);
    this.own_(v, live, dt);
    if ((this.tick -= dt) > 0) return;
    const step = 0.07 - this.tick, now = s.c.currentTime;
    this.tick = 0.07;
    const night = g.sky.night, wx = g.wx, season = g.weather.season(), L = this.L, on = live || menu ? 1 : 0.35, warm = season === 'winter' ? 0 : season === 'spring' ? 0.75 : season === 'summer' ? 1 : 0.35;
    const set = (k: keyof typeof L, vol: number, f?: number, tc = 0.35) => { L[k].g.setTargetAtTime(vol * on, now, tc); if (f) L[k].f.setTargetAtTime(f, now, tc); };
    const cabin = !!v && v.spec.cls !== 'bike' && g.rig.view !== 3, ride = g.transit.riding;
    this.worldLp.frequency.setTargetAtTime(inside ? 420 : cabin || ride ? 2400 : 18000, now, 0.12);
    this.world.gain.setTargetAtTime(inside ? 0.4 : cabin || ride ? 0.62 : 1, now, 0.12);
    const c = g.map.coverAt(w.x, w.z), shade = g.veg.shade(w.x, w.z), gust = 0.75 + 0.25 * Math.sin(this.t * 0.37) + 0.2 * Math.sin(this.t * 0.91 + 1), up = clamp((g.map.height(w.x, w.z) - 170) / 80, 0, 1), alt = clamp((g.player.pos.y - g.map.height(w.x, w.z)) / 14, 0, 1);
    set('wind', (0.025 + 0.2 * wx.wind * (0.6 + 0.6 * up + 0.9 * alt)) * gust, 260 + 260 * wx.wind * gust, 0.6);
    set('leaves', (0.006 + 0.05 * wx.wind * gust) * shade * (season === 'winter' ? 0.15 : 1), 3600, 0.6);
    set('rain', 0.13 * wx.rain, 2600 - 900 * wx.rain);
    set('drops', 0.1 * wx.rain * wx.rain);
    set('roof', (cabin || inside || ride ? 0.17 : 0) * wx.rain, inside ? 420 : 700);
    // how built-up is it here? the town hums by day
    const busy = g.traffic.agents.length ? clamp(g.traffic.agents.filter((a) => a.veh.mesh.visible && Math.hypot(a.veh.pos.x - w.x, a.veh.pos.z - w.z) < 260).length / 9, 0, 1) : 0;
    set('town', 0.11 * (0.25 + busy) * lerp(1, 0.35, night), 190, 1.5);
    const wl = g.water.level(w.x, w.z), lake = LANDMARKS.filter((l) => l.id === 'biaito' || l.id === 'pecato').reduce((a, l) => Math.min(a, Math.hypot(l.x - w.x, l.z - w.z)), 1e9), shore = clamp(1 - (lake - 90) / 330, 0, 1);
    set('lake', (wl !== null ? 0.12 : 0.055 * shore) * (0.7 + 0.5 * Math.sin(this.t * 1.1)), 480 + 160 * Math.sin(this.t * 0.7));
    set('crickets', 0.36 * warm * smooth(0.45, 0.95, night) * (1 - wx.rain) * (HARD.has(c) ? 0.5 : 1), undefined, 1.5);
    set('frogs', 0.32 * warm * smooth(0.3, 0.8, night) * shore, undefined, 1.5);
    const kind = inside ? this.kind : null;
    set('murmur', kind && TALKY.has(kind) ? 0.34 : kind && !['home', 'flat', 'villa'].includes(kind) ? 0.09 : !inside && !v ? 0.06 * clamp(g.crowd.list.filter((a) => Math.hypot(a.pos.x - w.x, a.pos.z - w.z) < 16).length / 8, 0, 1) : 0, undefined, 0.6);
    set('hum', kind && HUM.has(kind) ? 0.4 : 0);
    this.train(set, step);
    this.traffic_(step, on);
    if (live || menu) {
      if ((this.bird -= step) <= 0) {
        const h = S.hour, dawn = smooth(3.8, 5.2, h) * (1 - smooth(8, 10.5, h)), rate = (0.35 + 1.2 * dawn + 0.5 * shade) * (season === 'winter' ? 0.25 : season === 'autumn' ? 0.5 : 1) * (1 - 0.85 * wx.rain) * (inside ? 0.4 : 1);
        this.call(night, season, shade);
        this.bird = (night > 0.7 ? 9 + Math.random() * 16 : 1 + Math.random() * 3.4) / Math.max(0.12, night > 0.7 ? 1 : rate);
      }
      if ((this.far -= step) <= 0) { this.far = 14 + Math.random() * 30; if (busy > 0.15 && !inside) this.bark(Math.random() * 1.6 - 0.8, 0.05 + Math.random() * 0.06, this.world); }
      this.bells(S.hour);
    }
    this.music.update(step, menu ? 'menu' : !g.playing || this.mvol < 0.01 ? 'off' : g.races.on ? 'race' : night > 0.6 ? 'night' : 'day');
  }
  private own_(v: Vehicle | null, live: boolean, dt: number) {
    const s = this.s!, now = s.c.currentTime, L = this.L;
    if (!v || !live) { if (this.own.key) this.own.off(); for (const k of ['road', 'air', 'skid'] as const) L[k].g.setTargetAtTime(0, now, 0.1); return; }
    const a = Math.abs(v.v), k = a / 40, ride = v.spec.cls === 'bike';
    if (v.spec.fuel) { this.own.key = v; const empty = v.fuel <= 0; this.own.set(v.spec.kind, v.v, v.spec.top, empty ? 0 : v.v < -0.3 ? this.g.input.brake * 0.6 : v.throttle, empty ? 0 : ride ? 0.95 : 0.85, 0, 1, dt); } else {
      if (this.own.key) this.own.off();
      if (v.throttle < 0.05 && a > 1 && (this.clickAcc += a * dt) > 0.34) { this.clickAcc = 0; s.burst('bandpass', 4300, 5, 0.012, 0.16, {}, this.fx); } // freewheel
    }
    const soft = !HARD.has(this.g.map.coverAt(v.pos.x, v.pos.z));
    L.road.g.setTargetAtTime(v.onGround ? clamp(k * (soft ? 0.5 : 0.24), 0, 0.32) * (v.spec.fuel ? 1 : 0.5) : 0, now, 0.08);
    L.road.f.setTargetAtTime((soft ? 260 : 380) + k * 700, now, 0.1);
    L.air.g.setTargetAtTime(clamp(k * k * (ride ? 0.16 : 0.045), 0, 0.16), now, 0.1);
    L.air.f.setTargetAtTime(500 + k * 900, now, 0.1);
    const sk = v.onGround && a > 2.5 ? smooth(0.18, 0.75, Math.abs(v.slip)) : 0;
    L.skid.g.setTargetAtTime(sk * (soft ? 0.12 : 0.6) * (1 - 0.6 * groundUniforms.uWet.value), now, 0.04);
    L.skid.f.setTargetAtTime(soft ? 420 : 820 + 260 * Math.min(1, a / 25), now, 0.05);
  }
  private near: Agent[] = [];
  private traffic_(dt: number, on: number) {
    const w = this.g.worldPos(), list = this.g.traffic.agents.filter((a) => a.veh.mesh.visible && a.veh.spec.fuel).map((a) => ({ a, d: Math.hypot(a.veh.pos.x - w.x, a.veh.pos.z - w.z) })).filter((q) => q.d < 95).sort((a, b) => a.d - b.d).slice(0, 4);
    this.near = list.map((q) => q.a);
    for (const e of this.others) if (e.key && !this.near.includes(e.key as Agent)) e.off();
    for (const { a, d } of list) {
      const e = this.others.find((q) => q.key === a) ?? this.others.find((q) => !q.key);
      if (!e) continue;
      e.key = a;
      const V = a.veh, [, pan] = this.rel(V.pos.x, V.pos.z), vr = d > 1 ? (V.vel.x * (w.x - V.pos.x) + V.vel.z * (w.z - V.pos.z)) / d : 0;
      e.set(V.spec.kind, V.v, V.spec.top, clamp(V.throttle, 0, 1), (0.95 * on) / (1 + (d / 9) ** 1.7), pan, 1 / (1 - clamp(vr, -30, 30) / 343), dt);
    }
  }
  private train(set: (k: 'train' | 'rail', v: number, f?: number, tc?: number) => void, dt: number) {
    let best = 1e9, sp = 0, pan = 0;
    for (const t of this.g.traffic.trains) {
      if (!t.group.visible) continue;
      for (const c of t.group.children) { if (!c.visible) continue; const [d, p] = this.rel(c.position.x, c.position.z); if (d < best) (best = d), (sp = t.v), (pan = p); }
    }
    const k = 1 / (1 + (best / 45) ** 2), m = clamp(sp / 30, 0, 1);
    set('train', best < 900 ? 0.95 * k * (0.12 + m) : 0, 240 + 420 * m * k, 0.2);
    set('rail', best < 600 ? 0.1 * k * m * m : 0, 2100 + 500 * Math.sin(this.t * 3), 0.2);
    if (best < 260 && sp > 2 && (this.clack -= dt * sp) <= 0) { this.clack = 12.5; for (const t of [0, 0.075]) this.s!.burst('bandpass', 420, 1.3, 0.07, 0.9 * k * m, { t, pan }, this.world); }
  }
  /** Bells strike the hour; at noon they ring, an old Hungarian custom. */
  private bells(h: number) {
    const H = Math.floor(h);
    if (this.hour < 0 || Math.abs(H - this.hour) % 23 > 1) { this.hour = H; return; }
    if (H === this.hour) return;
    this.hour = H;
    if (H < 6 || H > 21) return;
    const s = this.s!;
    for (const c of this.churches) {
      const [d, pan] = this.rel(c.x, c.z), v = 0.2 / (1 + (d / 170) ** 2);
      if (v < 0.006) continue;
      const n = H === 12 ? 14 : ((H - 1) % 12) + 1, gap = H === 12 ? 1.05 : 1.7;
      for (let i = 0; i < n; i++) s.bell(H === 12 && i % 2 ? c.f * 1.19 : c.f, v, 3.6, i * gap + d / 343, pan * 0.7, this.world);
    }
  }
  /** used by tests to follow the state of the mix */
  debug() { return { on: !!this.s, state: this.ctx?.state ?? 'none', rpm: +(this.own?.rpm ?? 0).toFixed(2), gear: this.own?.gear ?? 0, cars: this.others.filter((e) => e.key).length, music: this.music?.playing ?? false }; }
}
