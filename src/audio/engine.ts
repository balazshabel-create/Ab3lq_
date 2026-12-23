import { clamp, damp } from '../core/math';
import type { VKind } from '../entities/vehicle-models';
import type { Synth } from './synth';

interface Tune { idle: number; max: number; gears: number[]; two: boolean; lp: number; vol: number; rattle: number }
const T = (idle: number, max: number, lp: number, vol: number, rattle = 0.12, two = false, gears = [0.2, 0.36, 0.54, 0.75, 1.08]): Tune => ({ idle, max, gears, two, lp, vol, rattle });
const TUNE: Partial<Record<VKind, Tune>> = {
  hatch: T(15, 92, 900, 0.3), sedan: T(14, 88, 800, 0.28), taxi: T(12, 74, 700, 0.3, 0.3), suv: T(13, 80, 760, 0.32, 0.2), van: T(11, 66, 640, 0.36, 0.45), pickup: T(11, 70, 700, 0.36, 0.4),
  sports: T(18, 128, 1700, 0.36, 0.08, false, [0.18, 0.32, 0.47, 0.63, 0.82, 1.05]), retro: T(19, 96, 1500, 0.3, 0.3, true, [0.3, 0.52, 0.78, 1.1]), bus: T(8.5, 40, 480, 0.46, 0.5, false, [0.16, 0.3, 0.5, 0.74, 1.05]),
  moto: T(20, 140, 1800, 0.32, 0.1, true, [0.2, 0.34, 0.5, 0.68, 0.86, 1.05]), scooter: T(28, 120, 1500, 0.22, 0.16, true, [1.08]),
};

/** One running engine: firing pulses through a filter, valve rattle and a gearbox that follows the speed. */
export class Engine {
  private o1: OscillatorNode; private o2: OscillatorNode;
  private lp: BiquadFilterNode; private g: GainNode; private ng: GainNode; private np: BiquadFilterNode; private pan: StereoPannerNode;
  private two = false;
  rpm = 0;
  gear = 0;
  private load = 0;
  key: unknown = null;

  constructor(private s: Synth, to: AudioNode) {
    const c = s.c;
    this.pan = c.createStereoPanner();
    this.pan.connect(to);
    this.g = s.gain(0, this.pan);
    this.lp = s.filter('lowpass', 500, 0.9, this.g);
    this.o1 = c.createOscillator();
    this.o2 = c.createOscillator();
    this.o1.setPeriodicWave(s.engineWave(false));
    this.o2.setPeriodicWave(s.engineWave(true));
    this.o2.detune.value = 9;
    const g1 = s.gain(0.6, this.lp), g2 = s.gain(0.3, this.lp);
    this.o1.connect(g1);
    this.o2.connect(g2);
    this.ng = s.gain(0, this.g);
    this.np = s.filter('bandpass', 1400, 0.8, this.ng);
    const n = c.createBufferSource();
    n.buffer = s.white;
    n.loop = true;
    n.connect(this.np);
    this.o1.start();
    this.o2.start();
    n.start();
  }
  /** @param v speed m/s, @param top top speed, @param gas 0..1 */
  set(kind: VKind, v: number, top: number, gas: number, vol: number, pan: number, shift: number, dt: number) {
    const t = TUNE[kind] ?? TUNE.hatch!, now = this.s.c.currentTime, f = Math.abs(v) / top, k = 0.05;
    if (t.two !== this.two) { this.two = t.two; this.o1.setPeriodicWave(this.s.engineWave(t.two)); }
    // change up late under load, change down with some hysteresis
    const up = 0.93 - (1 - this.load) * 0.32;
    while (this.gear < t.gears.length - 1 && f > t.gears[this.gear] * up) this.gear++;
    while (this.gear > 0 && f < t.gears[this.gear - 1] * (up - 0.18)) this.gear--;
    this.load = damp(this.load, gas, 5, dt);
    const slip = this.gear === 0 ? gas * 0.35 * clamp(1 - f / t.gears[0], 0, 1) : 0, want = clamp(f / t.gears[this.gear] + slip, 0, 1.08);
    this.rpm = damp(this.rpm, want, 7, dt);
    const hz = (t.idle + (t.max - t.idle) * this.rpm) * shift * (1 + Math.sin(now * 23) * 0.006);
    this.o1.frequency.setTargetAtTime(hz, now, 0.03);
    this.o2.frequency.setTargetAtTime(hz * 0.5, now, 0.03);
    this.lp.frequency.setTargetAtTime(t.lp * (0.45 + this.rpm * 1.5 + this.load * 0.9), now, k);
    this.np.frequency.setTargetAtTime(900 + this.rpm * 2600, now, k);
    this.ng.gain.setTargetAtTime(t.rattle * (0.12 + 0.3 * this.rpm + 0.2 * this.load), now, k);
    this.g.gain.setTargetAtTime(t.vol * vol * (0.42 + 0.33 * this.rpm + 0.4 * this.load), now, k);
    this.pan.pan.setTargetAtTime(clamp(pan, -1, 1), now, 0.08);
  }
  off() { this.g.gain.setTargetAtTime(0, this.s.c.currentTime, 0.12); this.rpm = this.load = 0; this.gear = 0; this.key = null; }
}
