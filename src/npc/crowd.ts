import * as THREE from 'three';
import { clamp, damp, dampAngle, hash2, pick, wrapAngle } from '../core/math';
import { Animal } from '../entities/animals';
import { Character } from '../entities/character';
import type { Obstacle } from '../entities/traffic';
import type { Ball } from '../game/ball';
import type { WorldIndex } from '../world/index';
import { EF, type MapData, RC } from '../world/mapdata';
import type { Places } from '../world/places';
import type { Props } from '../world/props';
import { pavement, routeLength, type Router } from '../world/router';
import type { Surfaces } from '../world/surfaces';
import type { Person, Slot, Town } from './people';

const SMALLTALK = ['…and then the bus just drove past!', 'The bakery had fresh pogácsa today.', 'My tomatoes are finally growing.', 'Did you see the deer last night?', 'They say it will rain on Friday.', 'We walked up to Nyakas-kő on Sunday.', 'The carp are biting at the lake.', 'Traffic on the M1 again, of course.', 'My nephew moved to Torbágy.', 'Igen, igen, exactly!', 'You should try the new café.', 'The viaduct looks lovely at sunset.', 'Na ne! Really?', 'My car makes that noise again.', 'Who won the match?'];
export interface CrowdEnv { p: THREE.Vector3; heading: number; view: { x: number; z: number }; day: number; hour: number; rain: number; night: number; onFoot: boolean; speed: number; car: { x: number; z: number; vx: number; vz: number; w: number } | null; rel: (id: string) => number }
type Mode = 'spot' | 'walk' | 'talk' | 'dodge' | 'follow';

export class Actor {
  ch: Character;
  pos = new THREE.Vector3();
  heading = 0;
  v = 0;
  mode: Mode = 'spot';
  slot: Slot;
  path: { x: number; z: number }[] | null = null;
  i = 0;
  want = 1.25;
  goal = '';
  dog: Animal | null = null;
  leash: THREE.Line | null = null;
  greeted = 0;
  t = 0;
  private acc = 0;
  dodge = { x: 0, z: 0 };
  seat = -1;
  jog = false;
  errand = false;
  leaveAt = 0;
  umbrella = false;
  constructor(public p: Person, slot: Slot) {
    this.ch = new Character(p.look, true);
    this.slot = slot;
  }
  animate(dt: number, d: number) {
    // far characters are animated less often
    this.acc += dt;
    if (d > 45 && this.acc < (d > 80 ? 0.12 : 0.05)) return;
    this.ch.update(this.acc);
    this.acc = 0;
  }
}

const rodGeo = new THREE.CylinderGeometry(0.006, 0.014, 2.6, 5).rotateX(Math.PI / 2 - 0.5).translate(0, 0.55, 1.05);
const rodMat = new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.6 });
const umbGeo = new THREE.ConeGeometry(0.62, 0.26, 10, 1, true).translate(0, 0.98, 0);
export const makeRod = () => new THREE.Mesh(rodGeo, rodMat);
const bookGeo = new THREE.BoxGeometry(0.2, 0.02, 0.15).translate(0, -0.08, 0.08);

/** Turns the daily plans of residents near the player into walking, sitting, fishing, talking people. */
export class Crowd {
  group = new THREE.Group();
  list: Actor[] = [];
  target = 26;
  range = 118;
  hidden = new Map<string, number>(); // person -> hour until which they stay away
  busy = new Set<string>(); // people used elsewhere (interiors, missions)
  ball: Ball | null = null;
  onSay: ((a: Actor, text: string, s?: number) => void) | null = null;
  onHit: ((a: Actor, v: number) => void) | null = null;
  bus: ((x: number, z: number) => { x: number; z: number } | null) | null = null;
  private scan = 0;
  private spawnT = 0;
  constructor(private town: Town, _map: MapData, private idx: WorldIndex, private surf: Surfaces, private router: Router, private places: Places, private props: Props) {}

  has(id: string) { return this.list.find((a) => a.p.id === id); }
  private make(p: Person, slot: Slot, x: number, z: number, h: number): Actor {
    const a = new Actor(p, slot);
    a.pos.set(x, this.surf.ground(x, z), z);
    a.heading = h;
    a.ch.root.position.copy(a.pos);
    a.ch.root.rotation.y = h;
    this.list.push(a);
    this.group.add(a.ch.root);
    return a;
  }
  remove(a: Actor) {
    this.group.remove(a.ch.root);
    if (a.dog) this.group.remove(a.dog.mesh), a.dog.dispose();
    if (a.leash) this.group.remove(a.leash), a.leash.geometry.dispose();
    if (a.seat >= 0) this.props.seats[a.seat].used = false;
    a.ch.dispose();
    this.list = this.list.filter((q) => q !== a);
  }
  clear() { for (const a of [...this.list]) this.remove(a); }
  /** Places a person at the spot their plan asks for. */
  private settle(a: Actor, s: Slot, env: CrowdEnv) {
    a.slot = s;
    a.mode = 'spot';
    a.path = null;
    a.v = 0;
    a.ch.speed = 0;
    a.ch.hold(null);
    let x = s.x, z = s.z, h = s.h;
    if (s.kind === 'terrace') {
      const q = this.props.nearSeat(s.x, s.z, 9);
      if (q) { const i = this.props.seats.indexOf(q); (a.seat = i), (q.used = true), (x = q.x), (z = q.z), (h = q.a); }
      else { x += hash2(a.p.n, 5) * 2 - 1; h = hash2(a.p.n, 6) * 6; }
    } else if (s.kind === 'sit' && s.seat !== undefined) {
      const q = this.props.seats[s.seat];
      if (!q.used) (a.seat = s.seat), (q.used = true);
    }
    if (s.kind === 'fish') { // side by side, never inside each other
      const spots = [[0.55, 0], [-0.55, 0], [0.55, -1.3], [-0.55, -1.3]].map(([q, d]) => [s.x + Math.cos(h) * q + Math.sin(h) * d, s.z - Math.sin(h) * q + Math.cos(h) * d]);
      const f = spots.find((q) => !this.list.some((o) => o !== a && Math.hypot(o.pos.x - q[0], o.pos.z - q[1]) < 0.8) && Math.hypot(env.p.x - q[0], env.p.z - q[1]) > 0.8) ?? spots[a.p.n % 4];
      (x = f[0]), (z = f[1]);
    }
    a.pos.set(x, this.surf.ground(x, z, 1e9), z);
    a.heading = h;
    const seated = a.seat >= 0;
    if (seated) a.pos.y = this.props.seats[a.seat].y - 0.45;
    a.ch.anim = seated ? (s.kind === 'terrace' ? 'eat' : 'sit') : s.kind === 'chat' ? 'talk' : s.kind === 'fish' ? 'fish' : s.kind === 'garden' ? 'work' : s.kind === 'exercise' ? 'exercise' : s.kind === 'view' && a.p.n % 2 ? 'photo' : s.kind === 'bus' && a.p.n % 3 === 0 ? 'phone' : 'move';
    if (s.kind === 'fish') a.ch.hold(makeRod());
    if (seated && s.label.startsWith('reading')) a.ch.hold(new THREE.Mesh(bookGeo, new THREE.MeshStandardMaterial({ color: 0x8a3a2a })));
  }
  private walkTo(a: Actor, x: number, z: number, then: Slot | null, goal: string): boolean {
    const r = this.router.route(a.pos.x, a.pos.z, x, z, 'walk');
    if (!r) return false;
    if (a.seat >= 0) (this.props.seats[a.seat].used = false), (a.seat = -1), (a.pos.y = this.surf.ground(a.pos.x, a.pos.z, a.pos.y + 1));
    a.path = [...pavement(r, a.p.n & 1 ? 1 : -1), { x, z }];
    a.i = 0;
    a.mode = 'walk';
    a.goal = goal;
    a.ch.anim = 'move';
    a.ch.hold(null);
    if (then) a.slot = then;
    return true;
  }
  private pace(a: Actor) { a.want = a.jog ? 2.9 : a.p.age > 66 ? 0.95 : 1.15 + hash2(a.p.n, 9) * 0.45; }
  private dogFor(a: Actor) {
    const d = new Animal('dog', a.p.n % 5);
    d.pos.copy(a.pos);
    a.dog = d;
    a.leash = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color: 0x2a2220 }));
    a.leash.frustumCulled = false;
    this.group.add(d.mesh, a.leash);
  }

  private static VISIBLE = new Set(['sit', 'chat', 'fish', 'play', 'exercise', 'garden', 'bus', 'terrace', 'view', 'patrol']);
  /** Density of residents who are out on the street. */
  private amount(h: number, rain: number) { return (h < 5.5 ? 0.06 : h < 7 ? 0.5 : h < 20 ? 1 : h < 22 ? 0.6 : 0.2) * (1 - rain * 0.55); }

  private recruit(env: CrowdEnv): boolean {
    const a = Math.random() * 6.283, d = 48 + Math.random() * 62, x = env.p.x + Math.sin(a) * d, z = env.p.z + Math.cos(a) * d;
    if (Math.sin(a) * env.view.x + Math.cos(a) * env.view.z > 0.35 && d < 82) return false;
    const n = this.idx.nearestEdge(x, z, (e) => !(e.flags & (EF.tunnel | EF.priv)) && ((e.cls >= RC.tertiary && e.cls <= RC.service) || e.cls >= RC.pedestrian) && e.cls !== RC.rail, 26);
    if (!n || Math.hypot(n.x - env.p.x, n.z - env.p.z) < 38) return false;
    const town = this.idx.buildings.near(n.x, n.z, 45).length > 0;
    if (!town && (this.list.filter((q) => q.errand).length > 4 || Math.random() < 0.6 || env.night > 0.4)) return false;
    for (let k = 0; k < 24; k++) {
      const p = this.town.random();
      if (this.has(p.id) || this.busy.has(p.id) || (this.hidden.get(p.id) ?? -1) > env.hour) continue;
      const s = this.town.at(p, env.day, env.hour);
      if (s.kind !== 'home' || Math.hypot(p.hx - n.x, p.hz - n.z) > (town ? 1500 : 5000)) continue;
      const sporty = p.hobby === 'jogging' || p.hobby === 'hiking' || p.hobby === 'photography' || p.dog || p.hobby === 'cycling';
      if (!town && !sporty) continue;
      // where are they going? shops, parks, home or a viewpoint
      const dirx = env.p.x - n.x, dirz = env.p.z - n.z;
      let gx = p.hx, gz = p.hz, goal = 'on the way home';
      if (Math.random() < 0.72 || !town) {
        const o = this.places.list.filter((q) => { const l = Math.hypot(q.x - n.x, q.z - n.z); return l > 60 && l < 900 && (q.x - n.x) * dirx + (q.z - n.z) * dirz > (Math.random() < 0.3 ? -1e9 : 0); });
        if (o.length && town) { const q = pick(Math.random, o); (gx = q.x), (gz = q.z), (goal = `going to ${q.name}`); }
        else { const e = this.idx.nearestEdge(n.x + dirx * 3 + (Math.random() - 0.5) * 200, n.z + dirz * 3 + (Math.random() - 0.5) * 200, (q) => q.cls >= RC.track && q.cls !== RC.rail, 200); if (e) (gx = e.x), (gz = e.z), (goal = p.dog ? 'walking the dog' : 'out for a walk'); }
      }
      const act = this.make(p, { ...s, kind: 'patrol', label: goal }, n.x, n.z, 0);
      if (!this.walkTo(act, gx, gz, null, goal) || routeLength(act.path!) < 50) { this.remove(act); return false; }
      act.errand = true;
      act.jog = p.hobby === 'jogging' && Math.random() < 0.65 && env.hour > 5 && env.hour < 21;
      if (act.jog) act.slot.label = act.goal = 'out jogging';
      this.pace(act);
      act.pos.x = act.path![0].x;
      act.pos.z = act.path![0].z;
      act.pos.y = this.surf.ground(act.pos.x, act.pos.z);
      const q = act.path![Math.min(1, act.path!.length - 1)];
      act.heading = Math.atan2(q.x - act.pos.x, q.z - act.pos.z);
      if (p.dog && !act.jog && env.hour > 5.5) this.dogFor(act);
      return true;
    }
    return false;
  }

  /** People whose plan puts them close to the player appear at that place. */
  private scanPlans(env: CrowdEnv) {
    const L = this.town.list, n = L.length, step = 40;
    for (let k = 0; k < step; k++) {
      const p = L[(this.scan = (this.scan + 1) % n)];
      if (this.busy.has(p.id) || (this.hidden.get(p.id) ?? -1) > env.hour) continue;
      const a = this.has(p.id), s = this.town.at(p, env.day, env.hour);
      if (a) {
        if (a.mode === 'spot' && s !== a.slot && !a.errand && s.kind !== a.slot.kind) {
          if (!this.walkTo(a, s.x, s.z, s, s.label)) this.remove(a);
          else this.pace(a);
        }
        continue;
      }
      if (!Crowd.VISIBLE.has(s.kind) || (env.rain > 0.35 && s.kind !== 'bus' && s.kind !== 'fish')) continue;
      const d = Math.hypot(s.x - env.p.x, s.z - env.p.z);
      if (d > this.range * 0.92 || this.list.length > this.target + 10) continue;
      const front = (s.x - env.p.x) * env.view.x + (s.z - env.p.z) * env.view.z > d * 0.4;
      if (d < 45 && front && this.warm <= 0) continue; // never pop up in plain sight
      this.settle(this.make(p, s, s.x, s.z, s.h), s, env);
      return;
    }
  }
  private warm = 60;
  /** Fill the surroundings immediately after a teleport or load. */
  prefill(env: CrowdEnv) {
    this.clear();
    this.warm = 60;
    for (let i = 0; i < 40; i++) this.scanPlans(env);
    for (let i = 0; i < 160 && this.list.length < this.target * this.amount(env.hour, env.rain); i++) this.recruit(env);
  }
  obstacles(): Obstacle[] { return this.list.map((a) => ({ x: a.pos.x, z: a.pos.z, r: 0.42, v: 0 })); }

  nearest(x: number, z: number, r: number): Actor | null {
    let b: Actor | null = null, d = r;
    for (const a of this.list) { const q = Math.hypot(a.pos.x - x, a.pos.z - z); if (q < d) (d = q), (b = a); }
    return b;
  }
  /** Lines people call out when something happens around them. */
  say(a: Actor, text: string, s = 2.6) { this.onSay?.(a, text, s); }

  startTalk(a: Actor) { a.ch.play('wave', 0.01); (a as any).back = { mode: a.mode, anim: a.ch.anim }; a.mode = 'talk'; a.v = 0; }
  endTalk(a: Actor) { const b = (a as any).back; if (!b) return; a.mode = b.mode; a.ch.anim = b.anim; }

  update(dt: number, env: CrowdEnv) {
    this.warm -= dt * 60;
    this.scanPlans(env);
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 0.35; if (this.list.length < this.target * this.amount(env.hour, env.rain)) this.recruit(env); }
    for (const a of [...this.list]) {
      const dx = env.p.x - a.pos.x, dz = env.p.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > this.range + 14 && a.mode !== 'follow') { this.remove(a); continue; }
      const shadow = d < 42;
      if (a.ch.mesh.castShadow !== shadow) a.ch.mesh.castShadow = shadow;
      a.t += dt;
      this.react(a, env, d, dt);
      if (a.mode === 'walk' || a.mode === 'follow') { if (this.move(a, env, dt, d)) continue; }
      else if (a.mode === 'dodge') {
        a.pos.x += a.dodge.x * dt * 3.4;
        a.pos.z += a.dodge.z * dt * 3.4;
        a.pos.y = this.surf.ground(a.pos.x, a.pos.z, a.pos.y + 0.3);
        a.ch.anim = 'jump';
        if (a.t > 0.55) { a.mode = a.path ? 'walk' : 'spot'; a.ch.anim = 'move'; a.t = 0; }
      } else if (a.mode === 'talk') {
        a.ch.speed = 0;
        const h = Math.atan2(dx, dz);
        if (a.seat < 0) a.heading = dampAngle(a.heading, h, 7, dt);
      } else if (a.slot.kind === 'play') this.playBall(a, env, dt);
      else if (a.slot.kind === 'bus' && this.bus) { const b = this.bus(a.pos.x, a.pos.z); if (b) { a.path = [b]; a.i = 0; a.mode = 'walk'; a.want = 1.6; a.goal = 'bus'; a.ch.anim = 'move'; } }
      a.ch.lookAt(d < 6 && (a.mode === 'talk' || a.greeted > 0) ? env.p.x : null, env.p.z, a.heading, dt);
      a.ch.root.position.copy(a.pos);
      a.ch.root.rotation.y = a.heading;
      a.animate(dt, d);
      if (a.dog) this.walkDog(a, dt);
      const umb = env.rain > 0.25 && a.seat < 0 && a.p.n % 5 < 3 && !a.jog && a.slot.kind !== 'fish' && a.slot.kind !== 'play';
      if (umb !== a.umbrella) { a.umbrella = umb; a.ch.hold(umb ? this.umbrellaMesh(a.p.n) : null); }
      if (a.umbrella && a.mode !== 'talk' && a.ch.anim === 'move') a.ch.anim = 'phone';
    }
  }
  private umbrellaMesh(n: number) {
    const m = new THREE.Mesh(umbGeo, new THREE.MeshStandardMaterial({ color: [0x26303a, 0x8a2f2f, 0x2f5a7a, 0x3a6a45, 0xc79a34][n % 5], side: THREE.DoubleSide, roughness: 0.8 }));
    m.rotation.set(1.15, 0, 0);
    return m;
  }
  /** returns true when the actor left the world */
  private move(a: Actor, env: CrowdEnv, dt: number, d: number): boolean {
    const P = a.path!;
    if (a.mode === 'follow') { // friends who tag along
      const gap = d - 1.9;
      a.v = damp(a.v, gap > 0.2 ? clamp(gap * 1.6, 0.8, 6.4) : 0, 6, dt);
      a.heading = dampAngle(a.heading, Math.atan2(env.p.x - a.pos.x, env.p.z - a.pos.z), 8, dt);
      this.step(a, dt);
      return false;
    }
    const q = P[a.i], tx = q.x - a.pos.x, tz = q.z - a.pos.z, l = Math.hypot(tx, tz);
    if (l < (a.i === P.length - 1 ? 0.35 : 0.8)) {
      if (++a.i >= P.length) {
        a.path = null;
        if (a.goal === 'bus') { this.hidden.set(a.p.id, 15.5); this.remove(a); return true; }
        if (!a.errand && Crowd.VISIBLE.has(a.slot.kind)) { this.settle(a, a.slot, env); return false; }
        this.hidden.set(a.p.id, env.hour + 0.8); // walks in through the door
        this.remove(a);
        return true;
      }
    }
    // wait for passing cars instead of walking into them, step around the player
    let want = a.want * (env.rain > 0.3 ? 1.12 : 1), side = 0;
    if (d < 1.3 && env.onFoot) { const f = (env.p.x - a.pos.x) * Math.sin(a.heading) + (env.p.z - a.pos.z) * Math.cos(a.heading); if (f > 0) (side = 0.9), (want *= 0.8); }
    a.v = damp(a.v, want, 5, dt);
    a.heading = dampAngle(a.heading, Math.atan2(tx, tz) + side, 6, dt);
    this.step(a, dt);
    return false;
  }
  private step(a: Actor, dt: number) {
    a.pos.x += Math.sin(a.heading) * a.v * dt;
    a.pos.z += Math.cos(a.heading) * a.v * dt;
    a.pos.y = damp(a.pos.y, this.surf.ground(a.pos.x, a.pos.z, a.pos.y + 0.4), 14, dt);
    a.ch.speed = a.v;
  }
  private walkDog(a: Actor, dt: number) {
    const g = a.dog!, w = a.p.n & 1 ? 0.75 : -0.75, bx = a.pos.x + Math.sin(a.heading) * 0.9 + Math.cos(a.heading) * w, bz = a.pos.z + Math.cos(a.heading) * 0.9 - Math.sin(a.heading) * w, dx = bx - g.pos.x, dz = bz - g.pos.z, l = Math.hypot(dx, dz);
    g.v = damp(g.v, clamp(l * 2.6, 0, 5), 7, dt);
    if (l > 0.12) { g.heading = dampAngle(g.heading, Math.atan2(dx, dz), 8, dt); g.pos.x += (dx / l) * Math.min(l, g.v * dt); g.pos.z += (dz / l) * Math.min(l, g.v * dt); }
    g.pos.y = this.surf.ground(g.pos.x, g.pos.z, a.pos.y + 0.5);
    g.u.uTail.value = 0.5 + Math.min(0.5, 1 / (1 + g.v));
    g.sync(dt);
    const at = a.leash!.geometry.attributes.position as THREE.BufferAttribute, hd = a.ch.bones[10].getWorldPosition(new THREE.Vector3());
    at.setXYZ(0, hd.x, hd.y - 0.08, hd.z);
    at.setXYZ(1, g.pos.x + Math.sin(g.heading) * 0.2, g.pos.y + 0.5, g.pos.z + Math.cos(g.heading) * 0.2);
    at.needsUpdate = true;
  }
  private playBall(a: Actor, env: CrowdEnv, dt: number) {
    const B = this.ball, s = a.slot;
    let tx = s.x + Math.sin(a.t * 0.35 + a.p.n) * 5, tz = s.z + Math.cos(a.t * 0.27 + a.p.n * 2) * 5;
    if (B && !B.held && Math.hypot(B.pos.x - s.x, B.pos.z - s.z) < 32) {
      const mine = this.list.filter((q) => q.slot.kind === 'play').sort((p, q) => Math.hypot(p.pos.x - B.pos.x, p.pos.z - B.pos.z) - Math.hypot(q.pos.x - B.pos.x, q.pos.z - B.pos.z)).slice(0, 2).includes(a);
      if (mine) { (tx = B.pos.x), (tz = B.pos.z); const l = Math.hypot(tx - a.pos.x, tz - a.pos.z); if (l < 0.7 && B.pos.y - a.pos.y < 0.7 && performance.now() - B.lastKick > 500) { a.ch.play('kick', 0.5); const ang = Math.random() * 6.28, gx = s.x + Math.sin(ang) * 11 - B.pos.x, gz = s.z + Math.cos(ang) * 11 - B.pos.z; B.kick(gx, gz, 5 + Math.random() * 5, 0.18); } }
    }
    const dx = tx - a.pos.x, dz = tz - a.pos.z, l = Math.hypot(dx, dz);
    a.v = damp(a.v, l > 0.5 ? clamp(l * 1.2, 0.5, 4.6) : 0, 4, dt);
    if (l > 0.3) a.heading = dampAngle(a.heading, Math.atan2(dx, dz), 7, dt);
    a.ch.anim = 'move';
    this.step(a, dt);
    void env;
  }
  private react(a: Actor, env: CrowdEnv, d: number, dt: number) {
    a.greeted = Math.max(0, a.greeted - dt);
    if (a.mode === 'dodge' || a.mode === 'talk') return;
    const c = env.car;
    if (c) {
      const v = Math.hypot(c.vx, c.vz), rx = a.pos.x - c.x, rz = a.pos.z - c.z;
      if (v > 3 && d < 6 + v) {
        const ux = c.vx / v, uz = c.vz / v, along = rx * ux + rz * uz, lat = rx * uz - rz * ux;
        if (along > -0.5 && along < 2.6 + v * 0.75 && Math.abs(lat) < c.w / 2 + 0.75) {
          const s = lat >= 0 ? 1 : -1;
          if (a.seat >= 0) (this.props.seats[a.seat].used = false), (a.seat = -1);
          a.dodge = { x: uz * s, z: -ux * s };
          a.heading = Math.atan2(a.dodge.x, a.dodge.z);
          a.mode = 'dodge';
          a.t = 0;
          this.say(a, pick(Math.random, ['Hé! Vigyázz!', 'Are you crazy?!', 'Úristen!', 'Slow down!']));
          if (along < 1.6 && v > 5) this.onHit?.(a, v);
          return;
        }
      }
    }
    // overheard on benches and corners
    if (a.mode === 'spot' && a.slot.kind === 'chat' && d < 13 && Math.random() < dt * 0.06) this.say(a, pick(Math.random, SMALLTALK), 3.2);
    if (!env.onFoot || d > 3.4 || a.greeted > 0) return;
    const facing = Math.abs(wrapAngle(Math.atan2(env.p.x - a.pos.x, env.p.z - a.pos.z) - a.heading)) < 1.5;
    if (!facing) return;
    a.greeted = 25;
    const r = env.rel(a.p.id);
    if (r >= 40) { this.say(a, pick(Math.random, ['Szia! Good to see you!', 'Hello, my friend!', 'Szevasz!'])); if (a.seat < 0) a.ch.play('wave', 1.5); }
    else if (r >= 12) this.say(a, pick(Math.random, ['Szia!', 'Hello again!', 'Helló!']));
    else if (r <= -10) this.say(a, 'Hmph.');
    else if (hash2(a.p.n, env.day) < (a.p.persona === 'shy' ? 0.15 : a.p.persona === 'cheerful' || a.p.persona === 'chatty' ? 0.8 : 0.45)) this.say(a, env.hour < 9 ? 'Jó reggelt!' : env.hour < 18 ? 'Jó napot!' : 'Jó estét!');
  }
}
