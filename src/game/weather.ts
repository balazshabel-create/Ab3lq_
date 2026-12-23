import { clamp, damp, hash2 } from '../core/math';
import { groundUniforms } from '../world/ground';
import { vegUniforms } from '../world/vegetation';
import type { Weather } from '../world/sky';
import type { Game } from './game';

type Kind = 'sunny' | 'fair' | 'cloudy' | 'overcast' | 'drizzle' | 'rain' | 'storm' | 'fog' | 'snow';
const K: Record<Kind, Weather & { label: string; icon: string }> = {
  sunny: { cloud: 0.08, rain: 0, fog: 0, wind: 0.2, snow: 0, label: 'sunny', icon: '☀️' },
  fair: { cloud: 0.35, rain: 0, fog: 0, wind: 0.3, snow: 0, label: 'fair', icon: '🌤️' },
  cloudy: { cloud: 0.62, rain: 0, fog: 0, wind: 0.45, snow: 0, label: 'cloudy', icon: '⛅' },
  overcast: { cloud: 0.88, rain: 0, fog: 0.05, wind: 0.4, snow: 0, label: 'overcast', icon: '☁️' },
  drizzle: { cloud: 0.85, rain: 0.3, fog: 0.15, wind: 0.3, snow: 0, label: 'light rain', icon: '🌦️' },
  rain: { cloud: 0.95, rain: 0.75, fog: 0.1, wind: 0.6, snow: 0, label: 'rain', icon: '🌧️' },
  storm: { cloud: 1, rain: 1, fog: 0.08, wind: 1, snow: 0, label: 'thunderstorm', icon: '⛈️' },
  fog: { cloud: 0.6, rain: 0, fog: 0.62, wind: 0.08, snow: 0, label: 'fog', icon: '🌫️' },
  snow: { cloud: 0.92, rain: 0, fog: 0.15, wind: 0.3, snow: 0.85, label: 'snow', icon: '🌨️' },
};
/** chances per season, drawn for every four-hour block */
const ODDS: Record<string, [Kind, number][]> = {
  spring: [['sunny', 22], ['fair', 30], ['cloudy', 20], ['overcast', 9], ['drizzle', 9], ['rain', 7], ['storm', 3]],
  summer: [['sunny', 40], ['fair', 30], ['cloudy', 14], ['overcast', 4], ['drizzle', 4], ['rain', 3], ['storm', 5]],
  autumn: [['sunny', 14], ['fair', 24], ['cloudy', 22], ['overcast', 16], ['drizzle', 12], ['rain', 12]],
  winter: [['sunny', 14], ['fair', 18], ['cloudy', 20], ['overcast', 20], ['drizzle', 6], ['snow', 22]],
};
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** Weather in four-hour blocks, decided by the date, so that the forecast is right and saves stay consistent. */
export class WeatherSystem {
  force: Kind | null = null;
  private wet = 0;
  private thunder = 8;
  constructor(private g: Game) {}
  season(day = this.g.S.day): Season {
    const f = this.g.settings.season;
    if (f !== 'auto') return f;
    const d = (this.doy(day) + 365) % 365;
    return d < 60 || d > 334 ? 'winter' : d < 152 ? 'spring' : d < 244 ? 'summer' : 'autumn';
  }
  /** Seasons change every ten days; the date inside a season decides the sun's path. */
  doy(day: number) {
    const f = this.g.settings.season, i = f === 'auto' ? Math.floor((day - 1) / 10) % 4 : ['spring', 'summer', 'autumn', 'winter'].indexOf(f), n = f === 'auto' ? (day - 1) % 10 : 5;
    return [118, 196, 282, 12][i] + n * 3;
  }
  kind(day: number, hour: number): Kind {
    if (this.force) return this.force;
    if (day === 1 && hour < 16) return hour < 11 ? 'fair' : 'sunny';
    const b = Math.floor(hour / 4), s = this.season(day), list = ODDS[s];
    if (hour < 8 && hour >= 4 && hash2(day, 77) < (s === 'autumn' ? 0.4 : s === 'winter' ? 0.25 : 0.1)) return 'fog';
    // neighbouring blocks share half of their luck, so days have a character
    let r = (hash2(day, b, 5) * 0.45 + hash2(day, 9, 5) * 0.55) * list.reduce((a, q) => a + q[1], 0);
    for (const [k, w] of list) if ((r -= w) <= 0) return k;
    return 'fair';
  }
  info(day: number, hour: number) { return K[this.kind(day, hour)]; }
  /** next blocks for the phone */
  forecast(n = 6) { const S = this.g.S, out: { day: number; hour: number; label: string; icon: string }[] = []; let d = S.day, b = Math.floor(S.hour / 4); for (let i = 0; i < n; i++) { const q = this.info(d, b * 4 + 1); out.push({ day: d, hour: b * 4, label: q.label, icon: q.icon }); if (++b > 5) (b = 0), d++; } return out; }
  /** jumps to the current weather, after sleeping or loading */
  snap() { this.g.S.doy = this.doy(this.g.S.day); Object.assign(this.g.wx, pickW(this.info(this.g.S.day, this.g.S.hour))); this.wet = this.g.wx.rain > 0.1 ? 1 : 0; this.seasons(1e3); }
  private seasons(dt: number) {
    const s = this.season(), wx = this.g.wx, u = groundUniforms, w = s === 'winter';
    const to = (v: { value: number }, x: number, k: number) => { v.value = Math.abs(v.value - x) < 0.002 ? x : damp(v.value, x, k, dt); };
    to(u.uAutumn, s === 'autumn' ? 1 : 0, 0.3);
    to(vegUniforms.uBare, w ? 0.93 : s === 'autumn' ? 0.12 : 0, 0.3);
    to(u.uDry, s === 'summer' ? 0.8 : s === 'autumn' ? 0.45 : 0.15, 0.3);
    to(u.uSnow, wx.snow > 0.2 ? 1 : w ? 0.42 : 0, 0.05);
    to(u.uWet, clamp(this.wet, 0, 1), 0.8);
  }
  update(dt: number) {
    const g = this.g, S = g.S, w = g.wx, t = this.info(S.day, S.hour);
    S.doy = this.doy(S.day);
    S.weather = t.label;
    g.weatherLabel = t.label;
    for (const k of ['cloud', 'rain', 'fog', 'wind', 'snow'] as const) w[k] = damp(w[k], t[k], 0.09, dt);
    this.wet = clamp(this.wet + (w.rain > 0.08 ? dt * 0.05 : -dt * 0.008), 0, 1);
    this.seasons(dt);
    if (w.rain > 0.85 && (this.thunder -= dt) <= 0) { this.thunder = 9 + Math.random() * 22; g.sky.lightning = 1; const d = 0.5 + Math.random() * 3; g.later(d, () => g.audio?.thunder(1 / (0.6 + d))); }
  }
  /** tyres on wet or snowy roads */
  get grip() { return 1 - groundUniforms.uWet.value * 0.14 - groundUniforms.uSnow.value * 0.24; }
}
const pickW = (k: Weather): Weather => ({ cloud: k.cloud, rain: k.rain, fog: k.fog, wind: k.wind, snow: k.snow });
