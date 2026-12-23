import * as THREE from 'three';
import type { Input } from '../core/input';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math';
import type { Surfaces } from '../world/surfaces';
import type { WaterSystem } from '../world/water';
import type { MapData } from '../world/mapdata';
import { Character, defaultLook } from './character';

export type PlayerMode = 'foot' | 'vehicle' | 'seat' | 'interior' | 'ride';

export class Player {
  ch = new Character(defaultLook());
  pos = new THREE.Vector3(0, 0, 0);
  vel = new THREE.Vector3();
  heading = 0;
  onGround = true;
  swimming = false;
  mode: PlayerMode = 'foot';
  stamina = 1;
  /** movement is locked while a scripted animation / dialogue runs */
  frozen = false;
  speed = 0;
  private airT = 0;
  private stepAcc = 0;
  onStep: ((surface: string, run: boolean) => void) | null = null;
  onLand: ((v: number) => void) | null = null;
  distance = 0;
  steps = 0;
  energyFactor = 1;
  /** 0..1, trained in the gym and in the parks */
  fitness = 0;

  constructor(private map: MapData, private surf: Surfaces, private water: WaterSystem) {}

  teleport(x: number, z: number, y?: number, h?: number) {
    this.pos.set(x, y ?? this.surf.ground(x, z), z);
    this.vel.set(0, 0, 0);
    if (h !== undefined) this.heading = h;
    this.swimming = false;
    this.onGround = true;
    this.sync();
  }
  sync() {
    this.ch.root.position.copy(this.pos);
    this.ch.root.rotation.y = this.heading;
  }

  /** Ground query can be replaced while inside a building. */
  groundFn: ((x: number, z: number, y: number) => number) | null = null;
  collideFn: ((p: { x: number; z: number }, r: number, y0: number, y1: number) => void) | null = null;

  update(dt: number, inp: Input, camYaw: number) {
    if (this.mode !== 'foot' && this.mode !== 'interior') return;
    const mx = this.frozen ? 0 : inp.move.x, my = this.frozen ? 0 : inp.move.y, mag = Math.min(1, Math.hypot(mx, my));
    const inside = this.mode === 'interior';
    const lvl = inside ? null : this.water.level(this.pos.x, this.pos.z), gnd = this.ground(this.pos.x, this.pos.z, this.pos.y);
    const wasSwim = this.swimming;
    this.swimming = lvl !== null && lvl - gnd > 1.15 && this.pos.y < lvl - 0.95;
    const sprint = inp.held('sprint') && this.stamina > 0.02 && mag > 0.1 && !inside, walk = inp.held('walk');
    let top = this.swimming ? (sprint ? 1.9 : 1.15) : sprint ? 6.6 * (0.8 + 0.2 * this.energyFactor) : walk || inside ? 1.55 : 3.4;
    if (inp.usingPad || inp.touchMove) top *= mag;
    this.stamina = clamp(this.stamina + (sprint ? -dt / (26 + this.fitness * 34) : dt / 9), 0, 1);

    // camera relative direction; camYaw = direction the camera looks towards
    const wantH = Math.atan2(mx, my), dir = camYaw - wantH;
    let tx = 0, tz = 0;
    if (mag > 0.05) (tx = Math.sin(dir) * top), (tz = Math.cos(dir) * top);
    const acc = this.onGround || this.swimming ? (this.swimming ? 3 : 12) : 2.2;
    this.vel.x = damp(this.vel.x, tx, acc, dt);
    this.vel.z = damp(this.vel.z, tz, acc, dt);
    if (mag > 0.05) this.heading = dampAngle(this.heading, Math.atan2(tx, tz), this.onGround ? 11 : 4, dt);

    // steep slopes slow you down and finally stop you
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    if (this.onGround && !inside && !this.swimming) {
      const l = Math.hypot(this.vel.x, this.vel.z);
      if (l > 0.2) {
        const ux = this.vel.x / l, uz = this.vel.z / l, g1 = this.ground(this.pos.x + ux * 0.7, this.pos.z + uz * 0.7, this.pos.y + 0.6), sl = (g1 - gnd) / 0.7;
        const f = sl > 0 ? clamp(1.12 - sl * 0.62, 0, 1) : 1;
        if (sl > 1.45) (nx = this.pos.x), (nz = this.pos.z), (this.vel.x *= 0.5), (this.vel.z *= 0.5);
        else (nx = this.pos.x + this.vel.x * dt * f), (nz = this.pos.z + this.vel.z * dt * f);
      }
    }
    const p = { x: nx, z: nz };
    if (this.collideFn) this.collideFn(p, 0.28, this.pos.y + 0.35, this.pos.y + 1.6);
    else {
      this.surf.resolve(p, 0.32, this.pos.y + 0.4, this.pos.y + 1.65);
      const M = this.map.meta;
      p.x = clamp(p.x, M.x0 + 6, M.x0 + M.w - 6);
      p.z = clamp(p.z, M.z0 + 6, M.z0 + M.h - 6);
    }
    const moved = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
    this.pos.x = p.x;
    this.pos.z = p.z;
    this.distance += moved;
    this.speed = damp(this.speed, moved / Math.max(dt, 1e-4), 14, dt);

    if (this.swimming) {
      this.pos.y = damp(this.pos.y, lvl! - 1.38 + Math.sin(performance.now() * 0.002) * 0.03, 5, dt);
      this.vel.y = 0;
      this.onGround = false;
      if (!wasSwim) this.onStep?.('splash', true);
    } else {
      const g = this.ground(this.pos.x, this.pos.z, this.pos.y);
      if (this.onGround) {
        if (!this.frozen && inp.hit('jump')) {
          this.vel.y = 4.9;
          this.onGround = false;
          this.pos.y += 0.02;
        } else if (this.pos.y - g > 0.55) this.onGround = false;
        else this.pos.y = damp(this.pos.y, g, 28, dt);
      }
      if (!this.onGround) {
        this.airT += dt;
        this.vel.y -= 14 * dt;
        this.pos.y += this.vel.y * dt;
        if (this.pos.y <= g) {
          this.onLand?.(-this.vel.y);
          this.pos.y = g;
          this.vel.y = 0;
          this.onGround = true;
          this.airT = 0;
        }
      } else this.airT = 0;
    }
    // foot steps
    if (this.onGround || this.swimming) {
      this.stepAcc += moved;
      const st = this.swimming ? 1.3 : this.speed > 4 ? 1.5 : 0.78;
      if (this.stepAcc > st) (this.stepAcc = 0), this.steps++, this.onStep?.(this.swimming ? 'water' : 'ground', this.speed > 3.6);
    }
    const c = this.ch;
    c.anim = this.swimming ? 'swim' : this.airT > 0.12 ? 'jump' : c.anim === 'phone' && this.speed < 0.3 ? 'phone' : c.anim === 'talk' && this.speed < 0.2 ? 'talk' : 'move';
    c.speed = this.speed;
    this.sync();
  }
  ground(x: number, z: number, y: number) {
    return this.groundFn ? this.groundFn(x, z, y) : this.surf.ground(x, z, y);
  }
  /** relative angle helper for camera / GPS arrow */
  bearingTo(x: number, z: number) {
    return wrapAngle(Math.atan2(x - this.pos.x, z - this.pos.z) - this.heading);
  }
}
