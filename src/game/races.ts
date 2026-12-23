import * as THREE from 'three';
import { clamp, wrapAngle } from '../core/math';
import { Character, randomLook } from '../entities/character';
import { PAINTS, type VKind } from '../entities/vehicle-models';
import { Vehicle } from '../entities/vehicles';
import type { Marker } from '../ui/mapview';
import { textPlane } from '../world/kit';
import type { Game } from './game';
import type { Track } from './jobs';

export interface RaceDef { id: string; title: string; kind: 'bike' | 'car' | 'foot'; via: [number, number][]; ref: number; rivals: VKind[]; prize: number; text: string; hours?: [number, number] }
/** Courses are laid over the real street and trail network between these points. */
export const RACES: RaceDef[] = [
  { id: 'viaduct', title: 'Viaduct Ride', kind: 'bike', via: [[30, 60], [520, 60], [860, 265], [690, 267], [500, 279], [60, 95]], ref: 6.6, rivals: ['bicycle', 'bicycle', 'mtb'], prize: 14000, text: 'By bike from Fő tér, across the old railway bridge and back.' },
  { id: 'hills', title: 'Iharos Hill Race', kind: 'bike', via: [[1449, 1000], [1658, 503], [1834, 1293], [1449, 1010]], ref: 5.4, rivals: ['mtb', 'mtb', 'mtb'], prize: 18000, text: 'Forest tracks, roots and one long climb.' },
  { id: 'lake', title: 'Bia Lake Loop', kind: 'bike', via: [[-1163, 1060], [-1190, 1650], [-869, 1330], [-1150, 1050]], ref: 6.2, rivals: ['bicycle', 'mtb', 'bicycle'], prize: 13000, text: 'Between the castle, the ponds and the old centre.' },
  { id: 'stone', title: 'Nyakas-kő Run', kind: 'foot', via: [[560, 2150], [637, 2341], [522, 2531], [468, 2698]], ref: 3.9, rivals: ['hatch', 'hatch', 'hatch'], prize: 15000, text: 'On foot up the hundred steps to the necked stone.' },
  { id: 'gp', title: 'Industrial Park Night GP', kind: 'car', via: [[1500, -260], [1150, -420], [1700, -150], [1500, -250]], ref: 17, rivals: ['sedan', 'hatch', 'sports'], prize: 45000, text: 'The business park closes its roads for an organised race.', hours: [18, 24] },
  { id: 'rally', title: 'Country Rally', kind: 'car', via: [[-1500, 1250], [-900, 2300], [-560, 3700]], ref: 17, rivals: ['suv', 'pickup', 'hatch'], prize: 38000, text: 'A closed stage from Bia to Peca-tó.', hours: [7, 19] },
];
interface Pt { x: number; z: number; y: number; s: number; k: number }
interface Rival { v: Vehicle | null; ch: Character | null; s: number; sp: number; pace: number; side: number; done: number; i: number }

const gateGeo = new THREE.CylinderGeometry(0.07, 0.07, 3.2, 8).translate(0, 1.6, 0);
export class Races {
  on: { def: RaceDef; pts: Pt[]; len: number; gates: number[]; g: number; t: number; count: number; rivals: Rival[]; place: number; veh: Vehicle | null; off: number } | null = null;
  private meshes: THREE.Group[] = [];
  private flags = new THREE.Group();
  starts: { def: RaceDef; x: number; z: number; h: number; pts: Pt[] }[] = [];
  constructor(private g: Game) {
    for (const def of RACES) {
      const pts = this.course(def);
      if (!pts || pts.length < 10) continue;
      this.starts.push({ def, x: pts[0].x, z: pts[0].z, h: Math.atan2(pts[3].x - pts[0].x, pts[3].z - pts[0].z), pts });
    }
    const pole = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.5 });
    for (const s of this.starts) {
      const o = new THREE.Group(), b = textPlane('RAJT', 1.3, 0.55, '#b8442c', '#ffffff'), p = new THREE.Mesh(gateGeo, pole);
      b.position.set(0.7, 2.8, 0);
      const c = b.clone(); c.rotation.y = Math.PI; c.position.z = -0.02;
      p.castShadow = true;
      o.add(p, b, c);
      const x = s.x + Math.cos(s.h) * 3.4, z = s.z - Math.sin(s.h) * 3.4;
      o.position.set(x, g.surf.ground(x, z), z);
      o.rotation.y = s.h + Math.PI;
      this.flags.add(o);
    }
    g.scene.add(this.flags);
    for (let k = 0; k < 2; k++) {
      const o = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: k ? 0xf2c230 : 0x46b06a, emissive: k ? 0xf2c230 : 0x46b06a, emissiveIntensity: 0.7, transparent: true, opacity: k ? 0.5 : 1 });
      for (const s of [-1, 1]) { const q = new THREE.Mesh(gateGeo, m); q.position.x = s; q.name = s < 0 ? 'l' : 'r'; o.add(q); }
      const b = new THREE.Mesh(new THREE.BoxGeometry(1, 0.35, 0.06), m);
      b.name = 'b';
      b.position.y = 3.05;
      o.add(b);
      o.visible = false;
      g.scene.add(o);
      this.meshes.push(o);
    }
    g.act.extra.push((x, z, _y, add) => {
      if (this.on) return;
      for (const s of this.starts) if (Math.hypot(s.x - x, s.z - z) < 7) { const H = s.def.hours, closed = H && (g.S.hour < H[0] || g.S.hour >= H[1]), b = g.S.best[`race:${s.def.id}`]; add({ key: 'E', d: -0.3, label: closed ? `${s.def.title} (from ${g.clock(H![0])})` : `Start: ${s.def.title}`, sub: b ? `best ${this.fmt(b)}` : s.def.kind === 'foot' ? 'on foot' : s.def.kind === 'bike' ? 'bicycles only' : 'any car or motorbike', run: () => (closed ? g.hud.toast(`${s.def.title} takes place between ${g.clock(H![0])} and ${g.clock(H![1])}.`, 'info') : this.start(s.def.id)) }); }
    });
    g.updaters.push((dt) => this.update(dt));
    g.markers.push(() => this.markers());
  }
  fmt(t: number) { return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t * 10) % 10)}`; }
  private course(d: RaceDef): Pt[] | null {
    const g = this.g, raw: { x: number; z: number }[] = [];
    for (let i = 1; i < d.via.length; i++) {
      const r = g.router.route(d.via[i - 1][0], d.via[i - 1][1], d.via[i][0], d.via[i][1], d.kind === 'car' ? 'drive' : 'walk');
      if (!r) return null;
      // the router adds a short walk from the door to the road at both ends, the course starts on the road
      for (const p of r.slice(i === 1 ? 1 : 0, r.length - 1)) if (!raw.length || Math.hypot(raw[raw.length - 1].x - p.x, raw[raw.length - 1].z - p.z) > 0.6) raw.push(p);
    }
    const out: Pt[] = [];
    let s = 0;
    for (let i = 1; i < raw.length; i++) {
      const a = raw[i - 1], b = raw[i], l = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(l / 4));
      for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, y: 0, s: s + (l * k) / n, k: 0 });
      s += l;
    }
    // rounded corners and local curvature
    for (let r = 0; r < 3; r++) for (let i = 1; i < out.length - 1; i++) (out[i].x = (out[i - 1].x + out[i].x * 2 + out[i + 1].x) / 4), (out[i].z = (out[i - 1].z + out[i].z * 2 + out[i + 1].z) / 4);
    s = 0;
    out.forEach((p, i) => { if (i) s += Math.hypot(p.x - out[i - 1].x, p.z - out[i - 1].z); p.s = s; });
    for (let i = 2; i < out.length - 2; i++) { const a = out[i - 2], b = out[i], c = out[i + 2]; out[i].k = Math.abs(wrapAngle(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z))) / Math.max(1, b.s - a.s); }
    return out;
  }
  start(id: string) {
    const g = this.g, st = this.starts.find((q) => q.def.id === id)!, d = st.def, drv = g.driving.phase === 'driving' ? g.driving.v : null;
    if (g.play!.busy || g.jobs?.on) return g.hud.toast('Finish what you are doing first.', 'warn');
    if (d.kind === 'foot' && drv) return g.hud.toast('This is a running race. Leave your vehicle.', 'warn');
    if (d.kind === 'bike' && (!drv || drv.spec.fuel)) return g.hud.toast('You need a bicycle for this. BiaShare bikes are parked around town.', 'warn');
    if (d.kind === 'car' && (!drv || !drv.spec.fuel || drv.spec.cls === 'bus' || drv.spec.kind === 'scooter')) return g.hud.toast('You need a car or a motorbike for this.', 'warn');
    const pts = st.pts, len = pts[pts.length - 1].s, N = Math.max(4, Math.round(len / (d.kind === 'car' ? 170 : 120))), gates: number[] = [];
    for (let k = 1; k <= N; k++) { const s = (len * k) / N; gates.push(Math.min(pts.length - 1, pts.findIndex((p) => p.s >= s - 0.01) < 0 ? pts.length - 1 : pts.findIndex((p) => p.s >= s - 0.01))); }
    const rivals: Rival[] = d.rivals.map((k, i) => {
      const ch = d.kind === 'car' ? null : new Character(randomLook(Math.random, 22 + i * 8)), v = d.kind === 'foot' ? null : new Vehicle(k, PAINTS[(i * 4 + 4) % PAINTS.length]);
      if (v) { v.driver = 'ai'; g.scene.add(v.mesh); }
      if (ch) { g.scene.add(ch.root); ch.anim = v ? 'ride' : 'move'; }
      return { v, ch, s: 0, sp: 0, pace: [1.04, 0.94, 0.84][i] * (0.97 + Math.random() * 0.06), side: (i - 1) * (d.kind === 'car' ? 2.6 : 1.2), done: 0, i: 0 };
    });
    if (drv) { drv.place(st.x, st.z, st.h, g.surf); g.player.pos.copy(drv.pos); } else g.player.teleport(st.x, st.z, undefined, st.h);
    g.rig.snap(g.player.pos, st.h);
    g.player.frozen = true;
    if (d.kind === 'car') (g.traffic.closed = true), g.traffic.clearNear(st.x, st.z, 1e9);
    this.on = { def: d, pts, len, gates, g: 0, t: 0, count: 3.6, rivals, place: 0, veh: drv, off: 0 };
    this.gates();
    for (const r of rivals) this.pose(r, 0.016);
    g.events.emit('race:start', id);
  }
  private gates() {
    const R = this.on;
    this.meshes.forEach((m, k) => {
      const i = R?.gates[R.g + k];
      m.visible = i !== undefined && i !== null;
      if (!R || i === undefined) return;
      const p = R.pts[i], q = R.pts[Math.max(0, i - 2)], a = Math.atan2(p.x - q.x, p.z - q.z), w = R.def.kind === 'car' ? 5 : 2.6;
      m.position.set(p.x, this.g.surf.ground(p.x, p.z), p.z);
      m.rotation.y = a;
      m.getObjectByName('l')!.position.x = -w;
      m.getObjectByName('r')!.position.x = w;
      m.getObjectByName('b')!.scale.x = w * 2;
    });
  }
  private pose(r: Rival, dt: number) {
    const R = this.on!, P = R.pts, g = this.g;
    while (r.i < P.length - 2 && P[r.i + 1].s <= r.s) r.i++;
    const a = P[r.i], b = P[r.i + 1], t = clamp((r.s - a.s) / Math.max(0.01, b.s - a.s), 0, 1), c = P[Math.min(P.length - 1, r.i + 3)], h = Math.atan2(c.x - a.x, c.z - a.z);
    const x = a.x + (b.x - a.x) * t + Math.cos(h) * r.side, z = a.z + (b.z - a.z) * t - Math.sin(h) * r.side, y = g.surf.ground(x, z, r.v ? r.v.pos.y || 1e9 : r.ch!.root.position.y || 1e9, 1.4);
    if (r.v) {
      const f = g.surf.ground(x + Math.sin(h) * 1.4, z + Math.cos(h) * 1.4, y + 0.6), pitch = Math.atan2(y - f, 1.4);
      const dh = wrapAngle(h - r.v.heading);
      r.v.follow(x, y, z, r.v.heading + clamp(dh, -3 * dt - (r.s < 1 ? 9 : 0), 3 * dt + (r.s < 1 ? 9 : 0)), pitch, r.sp, clamp(dh * 2, -0.5, 0.5), dt, 0);
      if (r.ch) { const c = r.ch, v = r.v; c.root.position.copy(v.pos); c.root.rotation.set(v.pitch, v.heading, v.tiltZ, 'YXZ'); c.speed = r.sp; c.steer = v.steer; c.crank = v.u.uCrank.value; c.update(dt); }
    } else if (r.ch) { r.ch.root.position.set(x, y, z); r.ch.root.rotation.y = h; r.ch.speed = r.sp; r.ch.update(dt); }
  }
  stop(why = '') {
    const R = this.on, g = this.g;
    if (!R) return;
    for (const r of R.rivals) { if (r.v) g.scene.remove(r.v.mesh), r.v.dispose(); if (r.ch) g.scene.remove(r.ch.root), r.ch.dispose(); }
    this.on = null;
    this.gates();
    g.traffic.closed = false;
    g.player.frozen = false;
    if (why) g.hud.toast(why, 'info');
  }
  private update(dt: number) {
    const R = this.on, g = this.g;
    if (!R) return;
    if (R.count > 0) {
      const b = Math.ceil(R.count);
      R.count -= dt;
      if (Math.ceil(R.count) !== b || R.count <= 0) { g.audio?.ui(R.count <= 0 ? 'go' : 'beep'); g.hud.banner(R.count <= 0 ? 'Rajt!' : String(Math.ceil(R.count)), '', 'p', R.count <= 0 ? 700 : 950); }
      if (R.count <= 0) g.player.frozen = false;
      return;
    }
    R.t += dt;
    const p = g.player.pos, drv = g.driving.phase === 'driving' ? g.driving.v : null;
    if (R.def.kind !== 'foot' ? drv !== R.veh : g.driving.active) { if ((R.off += dt) > 6) return this.stop('You left the race.'); } else R.off = 0;
    for (const r of R.rivals) {
      const k = R.pts[Math.min(R.pts.length - 1, r.i + 2)].k, top = R.def.ref * r.pace * (R.def.kind === 'car' ? 1.35 : 1.12), y0 = R.pts[r.i], y1 = R.pts[Math.min(R.pts.length - 1, r.i + 3)], up = R.def.kind === 'car' ? 0 : (g.map.height(y1.x, y1.z) - g.map.height(y0.x, y0.z)) / 12;
      const want = clamp(Math.min(top, Math.sqrt((R.def.kind === 'car' ? 7 : 4) / Math.max(0.004, k))), R.def.ref * 0.4, top) * clamp(1 - up * 1.8, 0.45, 1.3);
      r.sp += clamp(want - r.sp, -9 * dt, (R.def.kind === 'car' ? 4.5 : 2.4) * dt);
      if (r.s >= R.len) { r.sp = Math.max(0, r.sp - 6 * dt); if (!r.done) r.done = R.t; } else r.s = Math.min(R.len, r.s + r.sp * dt);
      this.pose(r, dt);
    }
    const q = R.pts[R.gates[R.g]], d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < (R.def.kind === 'car' ? 8 : 4.2)) {
      R.g++;
      g.audio?.ui('gate');
      if (R.g >= R.gates.length) return this.finish();
      this.gates();
    }
    const mine = R.g ? R.pts[R.gates[R.g - 1]].s : 0, gate = R.pts[R.gates[R.g]].s, prog = Math.max(mine, gate - d);
    R.place = 1 + R.rivals.filter((r) => r.s > prog).length;
  }
  private finish() {
    const R = this.on!, g = this.g, t = Math.round(R.t * 10) / 10, place = 1 + R.rivals.filter((r) => r.done).length, k = `race:${R.def.id}`, old = g.S.best[k], first = place === 1 && !g.S.stats[`won:${R.def.id}`];
    if (!old || t < old) g.S.best[k] = t;
    this.stop();
    const pay = Math.round((R.def.prize * [1, 0.6, 0.35, 0.12][place - 1] * (first ? 1.8 : 1)) / 100) * 100;
    if (place === 1) (g.S.stats[`won:${R.def.id}`] = 1), g.life.stat('wins');
    g.life.stat('races');
    g.life.feel(-0.03, R.def.kind === 'car' ? -0.01 : -0.08, 0.1);
    g.hud.banner(['Winner!', 'Second place', 'Third place', 'Fourth place'][place - 1], `${R.def.title} in ${this.fmt(t)}${old && t < old ? ', a new record' : ''}`, place === 1 ? 'z' : 's', 5200);
    g.life.earn(pay, `Prize, ${R.def.title}`);
    g.player.ch.play('cheer', 1.6);
    g.events.emit('race', { id: R.def.id, place, t });
  }
  markers(): Marker[] {
    const R = this.on;
    if (R) return R.gates.slice(R.g, R.g + 3).map((i): Marker => ({ x: R.pts[i].x, z: R.pts[i].z, kind: 'job' }));
    return this.starts.map((s): Marker => ({ x: s.x, z: s.z, kind: 'event', icon: '🏁', label: s.def.title }));
  }
  track(): Track | null {
    const R = this.on;
    if (!R) return null;
    const q = R.pts[R.gates[Math.min(R.g, R.gates.length - 1)]], p = this.g.player.pos;
    return { title: `${R.def.title}  ${this.fmt(R.t)}`, text: R.off > 0 ? `Get back within ${Math.ceil(6 - R.off)} s` : `Place ${Math.max(1, R.place)} of ${R.rivals.length + 1}, gate ${R.g + 1} of ${R.gates.length}`, dist: Math.hypot(q.x - p.x, q.z - p.z), color: 'p' };
  }
}
