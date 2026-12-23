import * as THREE from 'three';
import { damp, lerp, wrapAngle } from '../core/math';
import type { Vehicle } from '../entities/vehicles';
import type { Game } from './game';

type Phase = 'none' | 'entering' | 'driving' | 'exiting';

/** Getting in and out, steering the current vehicle, and keeping the rider attached to it. */
export class Driving {
  phase: Phase = 'none';
  v: Vehicle | null = null;
  private t = 0;
  private from = new THREE.Vector3();
  private fromH = 0;
  trip = 0;
  constructor(private g: Game) {}

  get active() { return this.phase !== 'none'; }
  get kind(): 'foot' | 'car' | 'bike' | 'bus' { return this.phase === 'driving' || this.phase === 'entering' ? (this.v!.spec.cls as 'car' | 'bike' | 'bus') : 'foot'; }

  private doorSpot(v: Vehicle): [number, number] {
    const s = v.spec;
    return s.cls === 'bike' ? v.local(0.55, -0.1) : s.cls === 'bus' ? v.local(-(s.W / 2 + 0.6), s.L / 2 - 0.9) : v.local(s.W / 2 + 0.55, s.wb * 0.08);
  }
  enter(v: Vehicle) {
    if (this.phase !== 'none') return;
    const p = this.g.player;
    this.v = v;
    this.phase = 'entering';
    this.t = 0;
    this.trip = 0;
    this.from.copy(p.pos);
    this.fromH = p.heading;
    p.mode = 'vehicle';
    p.speed = 0;
    this.g.vehicles.current = v;
    v.sync(0);
    if (v.spec.cls !== 'bike') v.doorTarget = 1;
    this.g.audio?.door(true);
  }
  exit(force = false) {
    if (this.phase !== 'driving' || !this.v) return;
    if (!force && Math.abs(this.v.v) > 4) { this.g.hud.toast('Slow down first', 'warn'); return; }
    this.phase = 'exiting';
    this.t = 0;
    this.v.doorTarget = this.v.spec.cls === 'bike' ? 0 : 1;
    this.g.audio?.door(true);
  }
  /** Immediately seats the player, used when loading a save. */
  seat(v: Vehicle) {
    this.v = v;
    this.phase = 'driving';
    v.driver = 'player';
    this.g.vehicles.current = v;
    this.g.player.mode = 'vehicle';
    v.doorTarget = 0;
  }
  private freeSpot(v: Vehicle): [number, number] {
    const s = v.spec, w = s.W / 2 + 0.6, g = this.g;
    for (const [a, b] of [[w, 0], [-w, 0], [0, -s.L / 2 - 0.7], [0, s.L / 2 + 0.7], [w + 1, 0], [-w - 1, 0]]) {
      const [x, z] = v.local(a, b), p = { x, z };
      g.surf.resolve(p, 0.32, v.pos.y + 0.4, v.pos.y + 1.6);
      if (Math.hypot(p.x - x, p.z - z) < 0.35 && Math.abs(g.surf.ground(x, z, v.pos.y, 0.9) - v.pos.y) < 1.3) return [x, z];
    }
    return v.local(w, 0);
  }

  update(dt: number) {
    if (this.phase === 'none') return;
    const g = this.g, v = this.v!, p = g.player, ch = p.ch, bike = v.spec.cls === 'bike';
    if (this.phase === 'entering') {
      this.t += dt;
      v.sync(dt);
      const [dx, dz] = this.doorSpot(v), y = g.surf.ground(dx, dz, v.pos.y, 0.9), k = Math.min(1, this.t / 0.35), face = bike ? v.heading : v.heading - Math.PI / 2 + Math.PI;
      if (this.t < 0.45) {
        ch.root.position.set(lerp(this.from.x, dx, k), lerp(this.from.y, y, k), lerp(this.from.z, dz, k));
        ch.root.rotation.set(0, this.fromH + wrapAngle(face - this.fromH) * k, 0);
        ch.anim = 'move';
        ch.speed = Math.hypot(dx - this.from.x, dz - this.from.z) > 0.4 ? 1.6 : 0;
      } else {
        const q = Math.min(1, (this.t - 0.45) / 0.4), [sx, sz] = bike ? v.local(0, 0) : v.local(v.spec.cls === 'bus' ? 0 : 0.36, v.spec.cls === 'bus' ? v.spec.L / 2 - 0.9 : 0.05);
        ch.anim = bike ? (v.spec.fuel ? 'moto' : 'ride') : 'sit';
        ch.root.position.set(lerp(dx, sx, q), v.pos.y + (bike ? 0 : 0.1), lerp(dz, sz, q));
        ch.root.rotation.set(0, face + wrapAngle(v.heading - face) * q, 0);
        if (q > 0.75 && !bike) ch.root.visible = false;
      }
      if (this.t > (bike ? 0.8 : 0.95)) {
        this.phase = 'driving';
        v.doorTarget = 0;
        v.driver = 'player';
        if (!bike) g.audio?.door(false);
        if (v.spec.fuel) g.audio?.startEngine(v);
        g.events.emit('drive:start', v);
      }
      p.pos.copy(v.pos);
    } else if (this.phase === 'driving') {
      const inp = g.input, stop = p.frozen;
      v.drive(dt, { throttle: stop ? 0 : inp.throttle, brake: stop ? 0 : inp.brake, steer: stop ? 0 : -inp.move.x, handbrake: stop || inp.held('handbrake') }, g.surf, g.map, g.water);
      v.lights = this.lightsManual ?? g.sky.night > 0.25;
      if (inp.hit('lights')) this.lightsManual = !v.lights;
      v.sync(dt);
      this.trip += Math.abs(v.v) * dt;
      p.pos.copy(v.pos);
      p.heading = v.heading;
      p.speed = Math.abs(v.v);
      if (bike) {
        ch.root.visible = g.rig.view !== 0;
        ch.anim = v.spec.fuel ? 'moto' : 'ride';
        ch.root.position.copy(v.pos);
        ch.root.rotation.set(v.pitch, v.heading, v.tiltZ, 'YXZ');
        ch.steer = damp(ch.steer, v.steer, 12, dt);
        ch.crank = v.u.uCrank.value;
        ch.speed = v.v;
      }
      if (v.sunk) this.sink();
      else if (inp.hit('vehicle')) this.exit();
    } else {
      this.t += dt;
      v.driver = null;
      v.vel.multiplyScalar(Math.exp(-6 * dt));
      v.drive(dt, { throttle: 0, brake: 0, steer: 0, handbrake: true }, g.surf, g.map, g.water);
      v.sync(dt);
      if (this.t > (bike ? 0.1 : 0.4)) {
        const [x, z] = this.freeSpot(v);
        ch.root.visible = true;
        ch.root.rotation.set(0, v.heading, 0);
        p.mode = 'foot';
        p.teleport(x, z, g.surf.ground(x, z, v.pos.y, 0.9), v.heading);
        v.doorTarget = 0;
        v.v = 0;
        v.vel.set(0, 0, 0);
        g.vehicles.current = null;
        this.phase = 'none';
        this.v = null;
        this.lightsManual = undefined;
        v.lights = false;
        g.audio?.stopEngine();
        if (!bike) g.audio?.door(false);
        g.events.emit('drive:end', v);
      }
    }
  }
  private lightsManual: boolean | undefined;
  private sink() {
    const v = this.v!, g = this.g, n = g.idx.nearestEdge(v.pos.x, v.pos.z, (e) => e.cls >= 4 && e.cls <= 11, 900);
    g.hud.toast('The vehicle was pulled out of the water. Recovery: 12 000 Ft', 'warn');
    g.money?.spend(12000, 'Vehicle recovery', true);
    v.cond = Math.max(0.25, v.cond - 0.25);
    if (n) v.place(n.x, n.z, Math.atan2(n.e.pts[n.i * 2 + 2] - n.e.pts[n.i * 2], n.e.pts[n.i * 2 + 3] - n.e.pts[n.i * 2 + 1]), g.surf);
    g.rig.snap(v.pos, v.heading);
  }
  /** Leaves the vehicle at once without animation (cut scenes, fast travel). */
  drop() {
    if (!this.v) return;
    const v = this.v;
    v.driver = null;
    v.doorTarget = 0;
    v.v = 0;
    v.vel.set(0, 0, 0);
    v.lights = false;
    this.g.vehicles.current = null;
    this.phase = 'none';
    this.v = null;
    this.g.player.mode = 'foot';
    this.g.player.ch.root.visible = true;
    this.g.player.ch.root.rotation.set(0, v.heading, 0);
    this.g.audio?.stopEngine();
    this.g.events.emit('drive:end', v);
  }
}
