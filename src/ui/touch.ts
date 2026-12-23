import type { Action } from '../core/input';
import type { Game } from '../game/game';
import { h } from './dom';

type Btn = [label: string, action: Action[]];
const FOOT: Btn[] = [['Jump', ['jump']], ['Use', ['interact']], ['Sit', ['sit']], ['Ride', ['vehicle']]];
const DRIVE: Btn[] = [['Horn', ['horn']], ['Lights', ['lights']], ['Slide', ['handbrake']], ['Get out', ['vehicle']]];
const TOP: Btn[] = [['Menu', ['pause']], ['Map', ['map']], ['Journal', ['journal']], ['Photo', ['photo']], ['View', ['camera']]];

/** On-screen stick and buttons, shown as soon as somebody touches the screen. */
export class Touch {
  private root = h('div.touch');
  private stick = h('div.stick', { 'aria-label': 'Move' });
  private knob = h('i');
  private foot: HTMLElement;
  private drive: HTMLElement;
  private seen = matchMedia('(pointer: coarse)').matches;
  private id = -1;
  private look = new Map<number, [number, number]>();
  private state = '';

  constructor(private g: Game, parent: HTMLElement) {
    this.stick.append(this.knob);
    this.root.append(this.stick, (this.foot = this.group('bt', FOOT)), (this.drive = this.group('bt', DRIVE)), this.group('tp', TOP));
    parent.append(this.root);
    addEventListener('touchstart', () => (this.seen = true), { passive: true });
    const move = (e: PointerEvent) => {
      if (e.pointerId !== this.id) return;
      const b = this.stick.getBoundingClientRect(), R = b.width / 2;
      let x = (e.clientX - b.left - R) / R, y = (b.top + R - e.clientY) / R;
      const l = Math.hypot(x, y), H = g.input.touchHeld;
      if (l > 1) (x /= l), (y /= l);
      this.knob.style.transform = `translate(${x * 41}px, ${-y * 41}px)`;
      g.input.touchMove = { x, y };
      if (l > 1.25 && g.player.mode === 'foot') H.add('sprint'); else H.delete('sprint');
    };
    const end = (e: PointerEvent) => { if (e.pointerId === this.id) this.release(); };
    this.stick.addEventListener('pointerdown', (e) => { this.id = e.pointerId; this.stick.setPointerCapture(e.pointerId); move(e); e.preventDefault(); });
    this.stick.addEventListener('pointermove', move);
    for (const n of ['pointerup', 'pointercancel'] as const) this.stick.addEventListener(n, end);
    // drag anywhere else to look around
    const c = g.renderer.domElement;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.look.set(e.pointerId, [e.clientX, e.clientY]); });
    c.addEventListener('pointermove', (e) => {
      const p = this.look.get(e.pointerId);
      if (!p || !g.input.enabled) return;
      const k = 0.0062 * g.input.sensitivity;
      g.input.look.x += (e.clientX - p[0]) * k;
      g.input.look.y += (e.clientY - p[1]) * k * (g.input.invertY ? -1 : 1);
      p[0] = e.clientX;
      p[1] = e.clientY;
    });
    for (const n of ['pointerup', 'pointercancel'] as const) c.addEventListener(n, (e) => this.look.delete(e.pointerId));
  }
  private group(cls: string, list: Btn[]) {
    return h(`div.${cls}`, null, list.map(([label, acts]) => {
      const b = h('button', { type: 'button' }, label), H = this.g.input.touchHeld;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); for (const a of acts) (H.add(a), this.g.input.press(a)); });
      for (const n of ['pointerup', 'pointercancel'] as const) b.addEventListener(n, () => { for (const a of acts) H.delete(a); });
      return b;
    }));
  }
  private release() {
    this.id = -1;
    this.knob.style.transform = '';
    this.g.input.touchMove = null;
    this.g.input.touchHeld.delete('sprint');
  }
  update() {
    const g = this.g, on = this.seen && g.playing && !g.paused && !g.dialog.open && !g.panels.open, car = g.driving.phase === 'driving', s = `${on}${car}`;
    if (s === this.state) return;
    this.state = s;
    this.root.classList.toggle('on', on);
    document.body.classList.toggle('touching', this.seen);
    this.foot.style.display = car ? 'none' : '';
    this.drive.style.display = car ? '' : 'none';
    if (!on) { this.release(); this.g.input.touchHeld.clear(); }
  }
}
