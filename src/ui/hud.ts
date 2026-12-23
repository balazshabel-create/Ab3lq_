import { clamp, wrapAngle } from '../core/math';
import type { MapView, Marker } from './mapview';
import { clear, clock, h, huf, metres, trail } from './dom';

export interface Prompt { key: string; label: string; sub?: string }
export interface HudState {
  x: number; z: number; heading: number; yaw: number; street: string; money: number; hour: number; day: string; weather: string;
  hunger: number; energy: number; comfort: number; stamina: number;
  car: { name: string; kmh: number; fuel: number; tank: number; cond: number } | null;
  track: { title: string; text: string; dist?: number; color?: 'k' | 'p' | 'z' | 's' } | null;
  nav: { turn: number; dist: number; street: string; total: number } | null;
  markers: Marker[]; route: { x: number; z: number }[] | null; indoor: boolean;
}
const SVG = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="#f3ede0" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = { hunger: SVG('<path d="M6 3v7a2.5 2.5 0 0 0 5 0V3M8.5 12.5V21M17 3c-2.5 1-3 5-3 8h3v10"/>'), energy: SVG('<path d="M13 2 5 14h6l-1 8 9-13h-6z"/>'), comfort: SVG('<path d="M4 11 12 4l8 7M6.5 9.5V20h11V9.5M10 20v-5h4v5"/>') };
const MCOL: Record<Marker['kind'], string> = { mission: '#b8352c', job: '#e0a03a', home: '#3a7f4a', car: '#22261f', place: '#6d6a5d', waypoint: '#2766a8', bus: '#1f5fae', event: '#8c4a78', landmark: '#7a5a34' };

export function drawMarker(g: CanvasRenderingContext2D, x: number, y: number, m: Marker, k = 1) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  if (m.icon) {
    g.fillStyle = '#fbfaf4';
    g.strokeStyle = m.color ?? MCOL[m.kind];
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(0, 0, 10.5, 0, 7);
    g.fill();
    g.stroke();
    g.font = '12px "Segoe UI Emoji","Noto Color Emoji",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#22261f';
    g.fillText(m.icon, 0, 1);
  } else { // trail mark
    g.fillStyle = '#fbfaf4';
    g.fillRect(-7, -7, 14, 14);
    g.fillStyle = m.color ?? MCOL[m.kind];
    g.fillRect(-7, -2.5, 14, 5);
    g.strokeStyle = 'rgba(0,0,0,.45)';
    g.lineWidth = 1;
    g.strokeRect(-7, -7, 14, 14);
  }
  g.restore();
}

export class Hud {
  root = h('div.hud.off');
  private disc = h('canvas') as HTMLCanvasElement;
  private plate = h('div.plate');
  private needs = h('div.needs');
  private mm: HTMLElement;
  private bars: Record<string, { box: HTMLElement; i: HTMLElement }> = {};
  private money = h('div.money');
  private when = h('div.when');
  private tracker = h('div.corner.tracker');
  private promptBox = h('div.corner.prompts');
  private toasts = h('div.corner.toasts');
  private speedo = h('div.corner.speedo');
  private navBox = h('div.corner.nav');
  private stam = h('div.corner.stamina', null, h('i'));
  private fadeBox = h('div.fade');
  private bannerBox = h('div.corner.banner');
  readonly panel = h('div.corner.gamepanel');
  private reticle = h('div.corner.reticle');
  private flashBox = h('div.flash');
  private finder = h('div.finder', null, h('p'));
  private off = document.createElement('canvas');
  private offAt = { x: 1e9, z: 0, s: 0 };
  private last = { money: NaN, track: '', prompts: '', nav: '', plate: '', when: '' };
  private bannerT = 0;
  scale = 0.42;

  constructor(private parent: HTMLElement, private view: MapView) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.disc.width = this.disc.height = 204 * dpr;
    for (const k of ['hunger', 'energy', 'comfort'] as const) { const i = h('i'), box = h('div', { title: k }, h('span', { html: ICON[k] }), h('b', null, i)); this.bars[k] = { box, i }; this.needs.append(box); }
    this.root.append((this.mm = h('div.corner.mm', null, h('div.disc', null, this.disc), this.plate)), this.needs, h('div.corner.top', null, this.money, this.when), this.tracker, this.navBox, this.toasts, this.promptBox, this.speedo, this.stam, this.bannerBox, this.panel, this.reticle, this.finder);
    for (const e of [this.speedo, this.navBox, this.panel, this.reticle, this.finder, this.bannerBox]) e.hidden = true;
    for (const e of [this.speedo, this.navBox, this.panel, this.finder, this.bannerBox]) e.style.display = 'none';
    this.reticle.style.display = 'none';
    parent.append(this.root, this.flashBox, this.fadeBox);
  }
  show(on: boolean) { this.root.classList.toggle('off', !on); }
  private vis(e: HTMLElement, on: boolean) { const d = on ? '' : 'none'; if (e.style.display !== d) (e.style.display = d), (e.hidden = !on); }
  setReticle(on: boolean) { this.vis(this.reticle, on); }
  setFinder(text: string | null) { this.root.classList.toggle('finding', text !== null); this.vis(this.finder, text !== null); if (text !== null) this.finder.firstChild!.textContent = text; }
  flash() { this.flashBox.animate?.([{ opacity: 0.9 }, { opacity: 0 }], 320); }
  setPanel(...kids: (Node | string)[]) { this.vis(this.panel, kids.length > 0); clear(this.panel); this.panel.append(...kids); }

  toast(text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info', ms = 4200) {
    const t = h(`div.toast.${kind}`, { role: 'status' }, text);
    this.toasts.append(t);
    while (this.toasts.childElementCount > 4) this.toasts.firstChild!.remove();
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 400);
  }
  /** forget banners and toasts of the life that just ended */
  clearNews() { this.bannerT = 0; this.vis(this.bannerBox, false); clear(this.toasts); }
  banner(title: string, text = '', color: 'k' | 'p' | 'z' | 's' = 'k', ms = 4600) {
    clear(this.bannerBox);
    this.bannerBox.append(trail(color), h('h2', null, title), h('p', null, text));
    this.vis(this.bannerBox, true);
    this.bannerT = ms / 1000;
  }
  fade(on: boolean, text = '') { this.fadeBox.textContent = text; this.fadeBox.classList.toggle('on', on); }

  /** tapping a prompt does the same as its key */
  onPrompt: ((key: Prompt['key']) => void) | null = null;
  prompts(list: Prompt[]) {
    const k = list.map((p) => p.key + p.label + (p.sub ?? '')).join('|');
    if (k === this.last.prompts) return;
    this.last.prompts = k;
    clear(this.promptBox);
    for (const p of list) this.promptBox.append(h('div.p', { onclick: () => this.onPrompt?.(p.key) }, h('kbd', null, p.key), h('span', null, p.label, p.sub ? h('small', null, '  ' + p.sub) : null)));
  }

  update(s: HudState, dt: number) {
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.vis(this.bannerBox, false);
    if (s.money !== this.last.money) {
      if (this.last.money === this.last.money) { const up = s.money > this.last.money; this.money.className = `money ${up ? 'up' : 'down'}`; setTimeout(() => (this.money.className = 'money'), 900); }
      this.last.money = s.money;
      this.money.textContent = huf(s.money);
    }
    const w = `${clock(s.hour)}|${s.day}|${s.weather}`;
    if (w !== this.last.when) { this.last.when = w; clear(this.when); this.when.append(clock(s.hour), h('span', null, `  ${s.day}  ${s.weather}`)); }
    if (s.street !== this.last.plate) { this.last.plate = s.street; this.plate.textContent = s.street; this.plate.style.display = s.street ? '' : 'none'; }
    for (const k of ['hunger', 'energy', 'comfort'] as const) { this.bars[k].i.style.width = `${Math.round(s[k] * 100)}%`; this.bars[k].box.className = s[k] < 0.25 ? 'low' : ''; }
    (this.stam.firstChild as HTMLElement).style.width = `${s.stamina * 100}%`;
    this.stam.style.opacity = s.stamina < 0.97 && !s.car ? '1' : '0';
    const tk = s.track ? s.track.title + s.track.text + (s.track.dist !== undefined ? metres(s.track.dist) : '') : '';
    if (tk !== this.last.track) {
      this.last.track = tk;
      clear(this.tracker);
      if (s.track) this.tracker.append(h('h4', null, trail(s.track.color ?? 'k'), s.track.title), h('p', null, s.track.text, s.track.dist !== undefined ? h('span.dist', null, ` (${metres(s.track.dist)})`) : null));
    }
    this.vis(this.speedo, !!s.car);
    if (s.car) {
      const c = s.car;
      if (!this.speedo.firstChild) this.speedo.append(h('div.nm'), h('div.v', null, h('span'), h('small', null, 'km/h')), h('div.g', null, h('span', null, 'Fuel'), h('b', null, h('i')), h('span', null, 'Condition'), h('b', null, h('i'))));
      const [nm, v, g] = [...this.speedo.children] as HTMLElement[];
      if (nm.textContent !== c.name) nm.textContent = c.name;
      v.firstChild!.textContent = String(Math.round(c.kmh));
      const k = g.children as unknown as HTMLElement[];
      const fuel = c.tank > 0;
      for (const i of [0, 1]) k[i].style.display = fuel ? '' : 'none';
      k[1].className = c.fuel / (c.tank || 1) < 0.15 ? 'low' : '';
      (k[1].firstChild as HTMLElement).style.width = `${(c.fuel / (c.tank || 1)) * 100}%`;
      k[3].className = c.cond < 0.35 ? 'low' : '';
      (k[3].firstChild as HTMLElement).style.width = `${c.cond * 100}%`;
    }
    this.vis(this.navBox, !!s.nav);
    this.root.classList.toggle('navon', !!s.nav);
    if (s.nav) {
      const n = s.nav, k = `${Math.round(n.turn * 4)}|${metres(n.dist)}|${n.street}|${metres(n.total)}`;
      if (k !== this.last.nav) {
        this.last.nav = k;
        clear(this.navBox);
        const a = clamp((-n.turn * 180) / Math.PI, -135, 135);
        this.navBox.append(h('span', { html: `<svg viewBox="0 0 34 34" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 31V17"/><g transform="rotate(${a} 17 17)"><path d="M17 17V5M10 11l7-7 7 7"/></g></svg>` }), h('div', null, h('b', null, `${metres(n.dist)}  ${n.street}`), h('span', null, `${metres(n.total)} to go`)));
      }
    }
    this.mm.classList.toggle('in', s.indoor);
    if (!s.indoor) this.minimap(s);
  }

  private minimap(s: HudState) {
    const c = this.disc, g = c.getContext('2d')!, W = c.width, k = W / 204, sc = this.scale * k * (s.car ? clamp(1 - s.car.kmh / 170, 0.5, 1) : 1.25), O = this.off, D = Math.round(W * 1.9);
    if (s.indoor) { g.fillStyle = '#cfc6b2'; g.fillRect(0, 0, W, W); }
    // the street drawing is cached off screen and only redrawn after moving a while
    const zs = Math.round(Math.log2(sc) * 5) / 5, S = Math.pow(2, zs);
    if (O.width !== D) O.width = O.height = D;
    if (Math.hypot(s.x - this.offAt.x, s.z - this.offAt.z) * S > W * 0.2 || this.offAt.s !== S) {
      this.offAt = { x: s.x, z: s.z, s: S };
      this.view.draw(O.getContext('2d')!, D, D, s.x, s.z, S);
    }
    g.save();
    g.translate(W / 2, W / 2);
    g.rotate(s.yaw + Math.PI); // view direction points up
    const ox = (s.x - this.offAt.x) * S, oz = (s.z - this.offAt.z) * S;
    if (!s.indoor) g.drawImage(O, -D / 2 - ox, -D / 2 - oz);
    if (s.route && !s.indoor) {
      g.strokeStyle = '#2766a8';
      g.lineWidth = 5 * k;
      g.lineJoin = g.lineCap = 'round';
      g.beginPath();
      s.route.forEach((p, i) => { const x = (p.x - s.x) * S, y = (p.z - s.z) * S; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.stroke();
    }
    g.restore();
    const R = W / 2 - 11 * k, rot = s.yaw + Math.PI, cs = Math.cos(rot), sn = Math.sin(rot);
    for (const m of s.markers) {
      const dx = (m.x - s.x) * S, dz = (m.z - s.z) * S;
      let x = dx * cs - dz * sn, y = dx * sn + dz * cs;
      const d = Math.hypot(x, y), edge = !m.near && (m.kind === 'mission' || m.kind === 'waypoint' || m.kind === 'job');
      if (d > R) { if (!edge) continue; (x *= R / d), (y *= R / d); }
      drawMarker(g, W / 2 + x, W / 2 + y, m, k * (d > R ? 0.8 : 0.92));
    }
    // player arrow and north mark
    g.save();
    g.translate(W / 2, W / 2);
    g.rotate(-wrapAngle(s.heading - s.yaw));
    g.scale(k, k);
    g.beginPath();
    g.moveTo(0, -11);
    g.lineTo(8, 9);
    g.lineTo(0, 4.5);
    g.lineTo(-8, 9);
    g.closePath();
    g.fillStyle = '#b5522f';
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.fill();
    g.stroke();
    g.restore();
    const nx = W / 2 + Math.sin(rot) * (W / 2 - 13 * k), ny = W / 2 - Math.cos(rot) * (W / 2 - 13 * k);
    g.font = `700 ${15 * k}px "Barlow Condensed",sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 3 * k;
    g.strokeStyle = '#fbfaf4';
    g.strokeText('N', nx, ny);
    g.fillStyle = '#b8352c';
    g.fillText('N', nx, ny);
  }
  destroy() { this.parent.removeChild(this.root); }
}
