import * as THREE from 'three';
import { GridIndex } from '../core/grid';
import { clamp, damp, hash2, lerp, wrapAngle } from '../core/math';
import { Cover } from '../world/cover';
import type { WorldIndex } from '../world/index';
import { EF, type MapData, RC } from '../world/mapdata';
import type { Collider, Surfaces } from '../world/surfaces';
import type { WaterSystem } from '../world/water';
import { PAINTS, SPECS, vehicleGeometry, vehicleMaterial, type VKind, type VSpec, type VUniforms } from './vehicle-models';

export type Owner = 'player' | 'share' | 'job' | 'ai' | 'mission';
export interface Controls { throttle: number; brake: number; steer: number; handbrake: boolean }

let nextId = 1;
/** A drivable vehicle: arcade bicycle-model physics plus everything the shader needs for its moving parts. */
export class Vehicle {
  id = nextId++;
  spec: VSpec;
  mesh: THREE.Mesh;
  u: VUniforms;
  pos = new THREE.Vector3();
  heading = 0;
  vel = new THREE.Vector3();
  v = 0; // signed forward speed
  yawRate = 0;
  steer = 0;
  pitch = 0;
  roll = 0;
  private squat = 0;
  private lean = 0;
  private vy = 0;
  onGround = true;
  door = 0;
  doorTarget = 0;
  lights = false;
  braking = false;
  indicator = 0;
  private blink = 0;
  fuel: number;
  /** weather: 1 dry, less on wet or snowy ground */
  static road = 1;
  cond = 1;
  dirt = 0;
  owner: Owner = 'ai';
  key = '';
  paint = 0xffffff;
  driver: 'player' | 'ai' | null = null;
  slip = 0;
  throttle = 0;
  odo = 0;
  /** tuning: 0..1 engine, grip */
  tune = { engine: 0, tyres: 0 };
  plate = '';
  onHit: ((impact: number) => void) | null = null;
  sunk = false;

  constructor(kind: VKind, paint?: number) {
    this.spec = SPECS[kind];
    const { mat, u } = vehicleMaterial();
    this.u = u;
    this.mesh = new THREE.Mesh(vehicleGeometry(kind), mat);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.rotation.order = 'YXZ';
    this.fuel = this.spec.tank;
    this.setPaint(paint ?? PAINTS[Math.floor(hash2(this.id, 7) * PAINTS.length)]);
    this.plate = `${String.fromCharCode(65 + (this.id * 7) % 26, 65 + (this.id * 11) % 26, 65 + (this.id * 5) % 26)}-${100 + ((this.id * 37) % 900)}`;
  }
  setPaint(c: number) {
    this.paint = c;
    this.u.uPaint.value.setHex(c);
  }
  place(x: number, z: number, h: number, surf: Surfaces, y?: number) {
    this.pos.set(x, y ?? surf.ground(x, z), z);
    this.heading = h;
    this.vel.set(0, 0, 0);
    this.v = this.yawRate = this.steer = this.vy = this.lean = 0;
    this.sunk = false;
    this.tilt(surf, 1);
    this.sync(0);
  }
  get fwd(): [number, number] { return [Math.sin(this.heading), Math.cos(this.heading)]; }
  /** World position of a local point (x = left, z = forward). */
  local(x: number, z: number): [number, number] {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    return [this.pos.x + c * x + s * z, this.pos.z - s * x + c * z];
  }
  circles(): [number, number, number][] {
    const s = this.spec, n = s.cls === 'bike' ? 1 : s.cls === 'bus' ? 5 : 3, r = s.cls === 'bike' ? 0.42 : s.W / 2 + 0.02, o: [number, number, number][] = [];
    for (let i = 0; i < n; i++) { const [x, z] = this.local(0, n === 1 ? 0 : lerp(-s.L / 2 + r, s.L / 2 - r, i / (n - 1))); o.push([x, z, r]); }
    return o;
  }

  /** Ground height below the four wheels gives position, pitch and roll. */
  private tilt(surf: Surfaces, k: number): number {
    const s = this.spec, hb = s.wb / 2, hw = s.cls === 'bike' ? 0.05 : s.W / 2 - 0.12, h = [[hw, hb], [-hw, hb], [hw, -hb], [-hw, -hb]].map(([a, b]) => { const [x, z] = this.local(a, b); return surf.ground(x, z, this.pos.y, 0.95); });
    const f = (h[0] + h[1]) / 2, r = (h[2] + h[3]) / 2, le = (h[0] + h[2]) / 2, ri = (h[1] + h[3]) / 2;
    this.pitch = lerp(this.pitch, Math.atan2(r - f, s.wb), k);
    this.roll = lerp(this.roll, s.cls === 'bike' ? 0 : Math.atan2(le - ri, hw * 2), k);
    return (f + r) / 2;
  }

  drive(dt: number, c: Controls, surf: Surfaces, map: MapData, water: WaterSystem) {
    const s = this.spec, [fx, fz] = this.fwd, rx = -fz, rz = fx;
    let vl = this.vel.x * fx + this.vel.z * fz, vs = this.vel.x * rx + this.vel.z * rz;
    const cover = map.coverAt(this.pos.x, this.pos.z), onDeck = surf.ground(this.pos.x, this.pos.z, this.pos.y, 0.95) > map.height(this.pos.x, this.pos.z) + 0.3;
    const hard = onDeck || cover >= Cover.road || cover === Cover.parking || cover === Cover.plaza || cover === Cover.industrial || cover === Cover.building, rough = s.kind === 'suv' || s.kind === 'pickup' || s.kind === 'mtb' ? 0.35 : s.kind === 'sports' ? 1.5 : 1;
    const mu = (hard ? 1 : 1 - 0.22 * rough) * Vehicle.road * s.grip * (1 + this.tune.tyres * 0.18);
    const powered = s.fuel === 0 || this.fuel > 0, acc = s.acc * (1 + this.tune.engine * 0.3) * (0.55 + 0.45 * this.cond) * (hard ? 1 : 1 - 0.18 * rough), top = s.top * (1 + this.tune.engine * 0.12) * (hard ? 1 : 1 - 0.4 * rough);
    const thr = this.onGround && powered ? c.throttle : 0;
    this.throttle = Math.abs(thr);
    let a = 0;
    this.braking = false;
    if (thr > 0) {
      if (vl < -0.5) (a += s.brake), (this.braking = true);
      else a += acc * thr * Math.max(0, 1 - Math.pow(Math.max(0, vl) / top, 2.2)) * (1 + 0.5 * Math.exp(-Math.abs(vl) / 4));
    }
    if (c.brake > 0 && this.onGround) {
      if (vl > 0.4) (a -= s.brake * c.brake * Math.min(1, mu)), (this.braking = true);
      else if (powered) a -= acc * 0.55 * c.brake * Math.max(0, 1 + vl / (s.cls === 'bike' ? 1.6 : 8));
    }
    if (c.handbrake) (a -= Math.sign(vl) * Math.min(6.5, Math.abs(vl) / dt / 2)), (this.braking = true);
    a -= vl * 0.045 + Math.sign(vl) * Math.min(Math.abs(vl) / Math.max(dt, 1e-3), s.fuel ? 0.45 : 0.28) + (hard ? 0 : vl * 0.16 * rough);
    if (this.onGround) a += 9.8 * Math.sin(this.pitch) * (s.fuel ? 0.55 : 0.75);
    const old = vl;
    vl += a * dt;
    if (!thr && !c.brake && Math.abs(vl) < 0.25 && Math.abs(this.pitch) < 0.25) vl = 0;
    if (c.handbrake && old * vl < 0) vl = 0;

    // steering softens with speed, the yaw rate is limited by grip
    const lim = s.steer / (1 + Math.pow(Math.abs(vl) / 15, 1.5) * 1.15);
    this.steer = damp(this.steer, c.steer * lim, c.steer ? 7 : 10, dt);
    let want = (vl * Math.tan(this.steer)) / s.wb;
    const g = (mu * 9.8 * 1.12) / Math.max(2.5, Math.abs(vl));
    want = clamp(want, -g, g) * (c.handbrake && Math.abs(vl) > 5 ? 1.55 : 1);
    this.yawRate = this.onGround ? damp(this.yawRate, want, 11, dt) : this.yawRate;
    const kLat = this.onGround ? (c.handbrake && s.cls !== 'bike' ? 1.5 : 9.5 * mu) : 0.1;
    vs *= Math.exp(-kLat * dt);
    this.slip = Math.abs(vs);
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    // velocity keeps its world direction while the body turns: that is what makes it slide
    this.vel.x = fx * vl + rx * vs;
    this.vel.z = fz * vl + rz * vs;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const M = map.meta;
    this.pos.x = clamp(this.pos.x, M.x0 + 12, M.x0 + M.w - 12);
    this.pos.z = clamp(this.pos.z, M.z0 + 12, M.z0 + M.h - 12);

    // walls, trunks, other vehicles
    const hit = { nx: 0, nz: 0 };
    for (const [x, z, r] of this.circles()) {
      const p = { x, z };
      if (!surf.resolve(p, r, this.pos.y + 0.45, this.pos.y + s.H, hit)) continue;
      this.pos.x += p.x - x;
      this.pos.z += p.z - z;
      const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
      if (vn < 0) {
        this.vel.x -= hit.nx * vn * 1.18;
        this.vel.z -= hit.nz * vn * 1.18;
        this.vel.multiplyScalar(0.985);
        const [cx, cz] = [x - this.pos.x, z - this.pos.z];
        this.yawRate += clamp((cz * hit.nx - cx * hit.nz) * -vn * 0.05, -1.4, 1.4);
        if (vn < -1.6) {
          if (s.fuel) this.cond = Math.max(0.12, this.cond - Math.pow((-vn - 1.6) / 40, 1.25));
          this.onHit?.(-vn);
        }
      }
    }
    const [f2, z2] = this.fwd;
    this.v = this.vel.x * f2 + this.vel.z * z2;

    // vertical motion
    const gy = this.tilt(surf, 1 - Math.exp(-14 * dt));
    if (this.onGround) {
      if (this.pos.y - gy > 0.5) (this.onGround = false), (this.vy = 0);
      else { const ny = damp(this.pos.y, gy, 22, dt); this.vy = clamp((ny - this.pos.y) / Math.max(dt, 1e-3), -6, 6); this.pos.y = ny; }
    } else {
      this.vy -= 11 * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= gy) { this.pos.y = gy; this.onGround = true; if (this.vy < -6) this.onHit?.(-this.vy * 0.5); this.vy = 0; }
    }
    const lv = water.level(this.pos.x, this.pos.z);
    this.sunk = lv !== null && lv - this.pos.y > 0.9;
    const d = Math.abs(this.v) * dt;
    this.odo += d;
    if (s.fuel) this.fuel = Math.max(0, this.fuel - ((d / 1000) * s.fuel * 0.05 * (1 + this.throttle * 0.6) + dt * 0.00025));
    if (!hard) this.dirt = Math.min(1, this.dirt + d * 0.0011);
    this.squat = damp(this.squat, clamp((vl - old) / Math.max(dt, 1e-3) / 9.8, -1.2, 1.2), 7, dt);
    this.lean = damp(this.lean, s.cls === 'bike' ? -clamp(Math.atan2(this.yawRate * vl, 9.8), -0.85, 0.85) : clamp((this.yawRate * vl) / 9.8, -1, 1) * 0.055, 8, dt);
  }

  sync(dt: number) {
    const s = this.spec;
    this.door = damp(this.door, this.doorTarget, 6, dt);
    this.u.uDoor.value = this.door;
    this.u.uSpin.value = (this.u.uSpin.value + (this.v * dt) / s.r) % (Math.PI * 2);
    if (s.fuel === 0) this.u.uCrank.value = (this.u.uCrank.value + (this.v * dt) / s.r / 2.4) % (Math.PI * 2);
    this.u.uSteer.value = this.steer;
    this.blink = (this.blink + dt) % 0.8;
    const on = this.blink < 0.4 ? 1 : 0;
    this.u.uInd.value.set(this.indicator > 0 ? on : 0, this.indicator < 0 ? on : 0);
    this.u.uLight.value.set(this.lights ? 1 : 0, this.braking ? 1 : 0, this.v < -0.3 ? 1 : 0, this.lights ? 0.6 : 0);
    this.u.uDirt.value = this.dirt;
    const m = this.mesh;
    m.position.copy(this.pos);
    m.rotation.set(this.pitch - this.squat * 0.035, this.heading, this.roll + this.lean);
    // bikes lean about the contact patch, cars roll on their springs
    if (s.cls === 'bike' && this.driver === null) m.rotation.z = -0.16;
  }
  get tiltZ() { return this.roll + this.lean; }
  /** kinematic placement used by AI drivers */
  follow(x: number, y: number, z: number, h: number, pitch: number, v: number, steer: number, dt: number, accel: number) {
    this.pos.set(x, y, z);
    this.yawRate = wrapAngle(h - this.heading) / Math.max(dt, 1e-3);
    this.heading = h;
    this.pitch = damp(this.pitch, pitch, 9, dt);
    this.v = v;
    this.steer = damp(this.steer, steer, 8, dt);
    this.squat = damp(this.squat, clamp(accel / 9.8, -0.8, 0.8), 6, dt);
    this.lean = damp(this.lean, this.spec.cls === 'bike' ? -clamp((this.yawRate * v) / 9.8, -0.5, 0.5) : 0, 5, dt);
    this.sync(dt);
  }
  dispose() {
    (this.mesh.material as THREE.Material).dispose();
  }
}

interface Parked { x: number; y: number; z: number; a: number; k: number; c: number; p: number }
const PK: VKind[] = ['hatch', 'sedan', 'suv', 'van', 'retro', 'pickup', 'sports'];

/** Owns all non-traffic vehicles and the thousands of parked cars. */
export class VehicleSystem {
  group = new THREE.Group();
  list: Vehicle[] = [];
  /** moving AI vehicles, maintained by the traffic system */
  ai: Vehicle[] = [];
  parked: Parked[] = [];
  private grid = new GridIndex(32);
  private inst: THREE.InstancedMesh[] = [];
  private last = new THREE.Vector3(1e9, 0, 0);
  /** excluded from collision queries while it is being driven */
  current: Vehicle | null = null;
  radius = 230;

  constructor(private map: MapData, private idx: WorldIndex, surf: Surfaces) {
    this.plantParked();
    const { mat } = vehicleMaterial(true);
    PK.forEach((k, i) => {
      const cap = i < 3 ? 130 : 40, m = new THREE.InstancedMesh(vehicleGeometry(k), mat, cap);
      m.setColorAt(0, new THREE.Color());
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.inst.push(m);
      this.group.add(m);
    });
    surf.dynamic.push((x, z, r, o) => this.colliders(x, z, r, o));
  }
  private plantParked() {
    const add = (x: number, z: number, a: number, s: number) => {
      const h = hash2(s, 21), k = h < 0.4 ? 0 : h < 0.66 ? 1 : h < 0.88 ? 2 : h < 0.94 ? 3 : h < 0.965 ? 4 : h < 0.99 ? 5 : 6, id = this.parked.length, n = { x: 0, y: 1, z: 0 };
      this.map.normal(x, z, n);
      if (hash2(s, 22) < 0.35) a += Math.PI;
      this.parked.push({ x, y: this.map.height(x, z) + 0.03, z, a, k, c: PAINTS[Math.floor(hash2(s, 23) * PAINTS.length)], p: Math.asin(clamp(n.x * Math.sin(a) + n.z * Math.cos(a), -0.4, 0.4)) });
      this.grid.insert(id, x, z, x, z);
    };
    this.map.f.spots.forEach((s, i) => { if (hash2(i, 20) < 0.52) add(s[0] / 10, s[1] / 10, (s[2] * Math.PI) / 180, i); });
    let q = 1e5;
    for (const e of this.map.edges) {
      if ((e.cls !== RC.residential && e.cls !== RC.living) || e.flags & (EF.bridge | EF.tunnel | EF.unpaved) || e.len < 30) continue;
      for (let s = 14; s < e.len - 14; s += 19) {
        q++;
        if (hash2(q, 30) > 0.34) continue;
        let i = 0;
        while (e.cum[i + 1] < s) i++;
        const t = (s - e.cum[i]) / (e.cum[i + 1] - e.cum[i]), dx = e.pts[i * 2 + 2] - e.pts[i * 2], dz = e.pts[i * 2 + 3] - e.pts[i * 2 + 1], L = Math.hypot(dx, dz), sd = hash2(q, 31) < 0.5 ? 1 : -1, o = (e.width / 2 + 1.0) * sd, x = e.pts[i * 2] + dx * t - (dz / L) * o, z = e.pts[i * 2 + 1] + dz * t + (dx / L) * o;
        if (this.idx.buildingGap(x, z, 3) < 1.6 || this.idx.roadGap(x, z, 2) < 0.75) continue;
        add(x, z, Math.atan2(dx, dz), q);
      }
    }
  }
  private colliders(x: number, z: number, r: number, out: Collider[]) {
    for (const id of this.grid.near(x, z, r + 3)) {
      const p = this.parked[id], s = SPECS[PK[p.k]], n = 3, w = s.W / 2;
      for (let i = 0; i < n; i++) { const d = (i - 1) * (s.L / 2 - w); out.push({ k: 0, x: p.x + Math.sin(p.a) * d, z: p.z + Math.cos(p.a) * d, r: w, y0: p.y - 0.5, y1: p.y + s.H }); }
    }
    for (const l of [this.list, this.ai]) for (const v of l) {
      if (v === this.current || Math.abs(v.pos.x - x) > r + 7 || Math.abs(v.pos.z - z) > r + 7) continue;
      for (const [cx, cz, cr] of v.circles()) out.push({ k: 0, x: cx, z: cz, r: cr, y0: v.pos.y - 0.5, y1: v.pos.y + v.spec.H });
    }
  }
  add(v: Vehicle) {
    this.list.push(v);
    this.group.add(v.mesh);
    return v;
  }
  remove(v: Vehicle) {
    const i = this.list.indexOf(v);
    if (i >= 0) this.list.splice(i, 1);
    this.group.remove(v.mesh);
    v.dispose();
  }
  /** Closest vehicle the player could get into. */
  nearest(x: number, z: number, r = 3): Vehicle | null {
    let b: Vehicle | null = null, d = r;
    for (const v of this.list) { let q = 1e9; for (const [cx, cz, cr] of v.circles()) q = Math.min(q, Math.hypot(cx - x, cz - z) - cr); if (q < d) (d = q), (b = v); }
    return b;
  }
  nearestParked(x: number, z: number, r = 2): Parked | null {
    let b: Parked | null = null, d = r;
    for (const id of this.grid.near(x, z, r + 3)) { const p = this.parked[id], q = Math.hypot(p.x - x, p.z - z) - 1.6; if (q < d) (d = q), (b = p); }
    return b;
  }
  /** Frees an area (missions, race starts, delivered cars). */
  clear(x: number, z: number, r: number) {
    for (const id of this.grid.near(x, z, r + 3)) { const p = this.parked[id]; if (Math.hypot(p.x - x, p.z - z) < r) p.x = p.z = 1e7; }
    this.last.set(1e9, 0, 0);
  }
  setRange(r: number) { this.radius = r; this.last.x = 1e9; }
  update(p: THREE.Vector3, dt: number) {
    for (const v of this.list) {
      const near = Math.abs(v.pos.x - p.x) < 420 && Math.abs(v.pos.z - p.z) < 420;
      v.mesh.visible = near;
      if (near && v !== this.current) v.sync(dt);
    }
    if (Math.hypot(p.x - this.last.x, p.z - this.last.z) < 12) return;
    this.last.copy(p);
    const n = this.inst.map(() => 0), m = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, 'YXZ'), c = new THREE.Color(), R = this.radius;
    for (const id of this.grid.near(p.x, p.z, R)) {
      const q = this.parked[id], im = this.inst[q.k];
      if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 > R * R || n[q.k] >= im.instanceMatrix.count) continue;
      m.makeRotationFromEuler(e.set(q.p, q.a, 0)).setPosition(q.x, q.y, q.z);
      im.setMatrixAt(n[q.k], m);
      im.setColorAt(n[q.k]++, c.setHex(q.c));
    }
    this.inst.forEach((im, k) => {
      im.count = n[k];
      im.visible = n[k] > 0;
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor!.needsUpdate = true;
    });
  }
}
