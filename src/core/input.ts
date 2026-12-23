import { clamp } from './math';

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'walk' | 'jump' | 'interact' | 'vehicle' | 'map' | 'inventory' | 'phone' | 'photo' | 'camera'
  | 'handbrake' | 'horn' | 'lights' | 'pause' | 'sit' | 'wave' | 'journal' | 'garage';

export const DEFAULT_KEYS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'], walk: ['ControlLeft'], jump: ['Space'], handbrake: ['Space'], interact: ['KeyE', 'Enter'], vehicle: ['KeyF'],
  map: ['KeyM'], inventory: ['KeyI', 'Tab'], phone: ['KeyP'], photo: ['KeyC'], camera: ['KeyV'], horn: ['KeyH'], lights: ['KeyL'],
  pause: ['Escape'], sit: ['KeyX'], wave: ['KeyG'], journal: ['KeyJ'], garage: ['KeyB'],
};
const PAD: Partial<Record<Action, number>> = { jump: 0, handbrake: 0, interact: 2, vehicle: 3, sprint: 10, map: 8, pause: 9, camera: 11, inventory: 13, photo: 12, horn: 1, lights: 15, phone: 14 };

/** Keyboard, mouse, gamepad and touch merged into one action state. */
export class Input {
  private down = new Set<string>();
  private pressedNow = new Set<Action>();
  private padPrev: boolean[] = [];
  private padHeld = new Set<Action>();
  touchHeld = new Set<Action>();
  move = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  throttle = 0;
  brake = 0;
  wheel = 0;
  mouseDown = false;
  mouseHit = false;
  locked = false;
  usingPad = false;
  /** gameplay input is ignored while menus are open */
  enabled = false;
  sensitivity = 1;
  invertY = false;
  touchMove: { x: number; y: number } | null = null;
  private drag = false;
  private any = new Set<string>();
  onPress: ((a: Action) => void) | null = null;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && (this.enabled || e.code === 'Tab')) e.preventDefault();
      if (e.repeat) return;
      this.usingPad = false;
      this.down.add(e.code);
      this.any.add(e.code);
      for (const a in DEFAULT_KEYS) if (DEFAULT_KEYS[a as Action].includes(e.code)) this.press(a as Action);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    el.addEventListener('mousedown', (e) => {
      this.mouseDown = this.mouseHit = e.button === 0;
      this.drag = true;
      if (this.enabled && !this.locked) this.lock();
    });
    addEventListener('mouseup', () => (this.mouseDown = this.drag = false));
    addEventListener('mousemove', (e) => {
      if (!this.enabled || !(this.locked || this.drag)) return;
      this.look.x += e.movementX * 0.0023 * this.sensitivity;
      this.look.y += e.movementY * 0.0023 * this.sensitivity * (this.invertY ? -1 : 1);
    });
    el.addEventListener('wheel', (e) => { if (this.enabled) (this.wheel += Math.sign(e.deltaY)), e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === el;
      if (was && !this.locked && this.enabled) this.press('pause');
    });
  }
  lock() {
    if (this.touchMove || matchMedia('(pointer: coarse)').matches) return;
    try {
      const p = this.el.requestPointerLock?.() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch { /* sandboxed frames may refuse pointer lock: dragging still works */ }
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }
  press(a: Action) {
    this.pressedNow.add(a);
    this.onPress?.(a);
  }
  held(a: Action) {
    return this.enabled && (DEFAULT_KEYS[a].some((k) => this.down.has(k)) || this.padHeld.has(a) || this.touchHeld.has(a));
  }
  /** true once per key press, gameplay only */
  hit(a: Action) {
    return this.enabled && this.pressedNow.has(a);
  }
  key(code: string) {
    return this.any.has(code);
  }
  poll(dt: number) {
    let x = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0), y = (this.held('forward') ? 1 : 0) - (this.held('back') ? 1 : 0);
    this.throttle = this.held('forward') ? 1 : 0;
    this.brake = this.held('back') ? 1 : 0;
    this.padHeld.clear();
    const pads = navigator.getGamepads?.() ?? [];
    const pad = [...pads].find((p) => p && p.connected && p.mapping === 'standard');
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
      const lx = dz(pad.axes[0]), ly = dz(pad.axes[1]), rx = dz(pad.axes[2]), ry = dz(pad.axes[3]);
      if (lx || ly || rx || ry || pad.buttons.some((b) => b.pressed)) this.usingPad = true;
      if (this.enabled) {
        if (lx || ly) (x = lx), (y = -ly);
        this.look.x += rx * Math.abs(rx) * 3.1 * dt * this.sensitivity;
        this.look.y += ry * Math.abs(ry) * 2.2 * dt * this.sensitivity * (this.invertY ? -1 : 1);
        this.throttle = Math.max(this.throttle, pad.buttons[7].value);
        this.brake = Math.max(this.brake, pad.buttons[6].value);
      }
      for (const a in PAD) {
        const i = PAD[a as Action]!;
        if (pad.buttons[i]?.pressed) {
          this.padHeld.add(a as Action);
          if (!this.padPrev[i]) this.press(a as Action);
        }
      }
      this.padPrev = pad.buttons.map((b) => b.pressed);
    }
    if (this.touchMove && this.enabled) (x = this.touchMove.x), (y = this.touchMove.y), (this.throttle = Math.max(0, y)), (this.brake = Math.max(0, -y));
    const l = Math.hypot(x, y);
    this.move.x = this.enabled ? (l > 1 ? x / l : clamp(x, -1, 1)) : 0;
    this.move.y = this.enabled ? (l > 1 ? y / l : clamp(y, -1, 1)) : 0;
  }
  endFrame() {
    this.pressedNow.clear();
    this.any.clear();
    this.look.x = this.look.y = this.wheel = 0;
    this.mouseHit = false;
  }
}
