import * as THREE from 'three';
import type { MapData } from '../world/mapdata';
import type { Surfaces } from '../world/surfaces';
import type { Input } from './input';
import { clamp, damp, dampAngle, lerp } from './math';

/** Smooth third-person orbit / chase camera with collision; also drives first person and photo mode. */
export class CameraRig {
  yaw = 0; // direction the camera looks towards (0 = +z / south)
  pitch = 0.22;
  dist = 4.2;
  private d = 4.2;
  private focus = new THREE.Vector3();
  private idle = 0;
  view = 1; // 0 first person, 1 near, 2 mid, 3 far
  fov = 62;
  private fovCur = 62;
  shake = 0;
  zoom = 1;
  constructor(public cam: THREE.PerspectiveCamera, private map: MapData, private surf: Surfaces) {}

  snap(p: THREE.Vector3, h: number) {
    this.focus.copy(p);
    this.yaw = h;
    this.d = this.dist;
  }
  update(dt: number, inp: Input, o: { x: number; y: number; z: number; heading: number; speed: number; kind: 'foot' | 'car' | 'bike' | 'bus'; inside?: { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number }; photo?: boolean; eye?: number }) {
    const car = o.kind !== 'foot';
    if (Math.abs(inp.look.x) + Math.abs(inp.look.y) > 1e-4) this.idle = 0;
    else this.idle += dt;
    this.yaw -= inp.look.x * this.zoom;
    this.pitch = clamp(this.pitch + inp.look.y * this.zoom, this.view === 0 || o.photo ? -1.35 : -0.5, 1.35);
    if (car && this.idle > 0.9 && Math.abs(o.speed) > 1.5) {
      const k = clamp(Math.abs(o.speed) / 9, 0, 1) * 3.2;
      this.yaw = dampAngle(this.yaw, o.speed < -0.5 ? o.heading + Math.PI : o.heading, k, dt);
      this.pitch = damp(this.pitch, 0.16, 1.4, dt);
    }
    const base = { foot: [0, 3.3, 5.2, 9], car: [0, 6.4, 8.6, 13], bike: [0, 4.4, 6.2, 10], bus: [0, 13, 17, 24] }[o.kind][this.view];
    this.dist = o.inside ? Math.min(2.9, base || 2.9) : base;
    const hgt = { foot: o.inside ? 1.72 : 1.52, car: 1.35, bike: 1.6, bus: 2.6 }[o.kind];
    const first = this.view === 0 || o.photo, eye = o.eye ?? (car ? 1.15 : 1.62);
    const lam = first ? 60 : car ? 16 : 18;
    this.focus.x = damp(this.focus.x, o.x, lam, dt);
    this.focus.z = damp(this.focus.z, o.z, lam, dt);
    this.focus.y = damp(this.focus.y, o.y + (first ? eye : hgt), first ? 40 : 12, dt);
    if (Math.hypot(this.focus.x - o.x, this.focus.z - o.z) > 14) this.focus.set(o.x, o.y + hgt, o.z);
    const cp = Math.cos(this.pitch), dx = Math.sin(this.yaw) * cp, dz = Math.cos(this.yaw) * cp, dy = -Math.sin(this.pitch), c = this.cam;
    if (first) {
      const f = car ? 0.25 : 0.12;
      c.position.set(this.focus.x + Math.sin(o.heading) * f, this.focus.y, this.focus.z + Math.cos(o.heading) * f);
    } else {
      // over-the-shoulder offset on foot
      const sh = o.kind === 'foot' && this.view === 1 ? (o.inside ? 0.5 : 0.42) : 0, rx = -Math.cos(this.yaw) * sh, rz = Math.sin(this.yaw) * sh;
      const fx = this.focus.x + rx, fz = this.focus.z + rz, fy = this.focus.y;
      let want = this.dist;
      if (o.inside) {
        const b = o.inside, m = 0.22;
        for (const [v, dd, lo, hi] of [[fx, -dx, b.minX + m, b.maxX - m], [fz, -dz, b.minZ + m, b.maxZ - m], [fy, -dy, -1e9, b.maxY - m]] as number[][]) {
          if (dd > 1e-4) want = Math.min(want, (hi - v) / dd);
          else if (dd < -1e-4) want = Math.min(want, (lo - v) / dd);
        }
        want = Math.max(0.35, want);
      } else {
        const hl = Math.hypot(dx, dz) || 1e-4, r = this.surf.raycast(fx, fz, -dx / hl, -dz / hl, want * hl, fy, -dy / hl, 0.25);
        want = Math.min(want, r / hl);
        for (let k = 1; k <= 8; k++) {
          const t = (want * k) / 8, gx = fx - dx * t, gz = fz - dz * t;
          if (fy - dy * t < this.map.height(gx, gz) + 0.28) { want = Math.max(0.5, (want * (k - 1)) / 8 + 0.1); break; }
        }
      }
      this.d = want < this.d ? damp(this.d, want, 30, dt) : damp(this.d, want, 4, dt);
      c.position.set(fx - dx * this.d, fy - dy * this.d, fz - dz * this.d);
      if (!o.inside) c.position.y = Math.max(c.position.y, this.map.height(c.position.x, c.position.z) + 0.25);
    }
    if (this.shake > 0.001) {
      c.position.x += (Math.random() - 0.5) * this.shake * 0.25;
      c.position.y += (Math.random() - 0.5) * this.shake * 0.25;
      this.shake = damp(this.shake, 0, 7, dt);
    }
    c.lookAt(c.position.x + dx, c.position.y + dy, c.position.z + dz);
    const f = (car ? lerp(this.fov, this.fov + 14, clamp(Math.abs(o.speed) / 40, 0, 1)) : this.fov + clamp(o.speed - 4, 0, 3) * 1.6) * this.zoom;
    this.fovCur = damp(this.fovCur, f, 6, dt);
    if (Math.abs(c.fov - this.fovCur) > 0.02) (c.fov = this.fovCur), c.updateProjectionMatrix();
  }
}
