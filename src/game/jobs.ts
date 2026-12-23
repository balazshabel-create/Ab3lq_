import * as THREE from 'three';
import { clamp, pick } from '../core/math';
import type { VKind } from '../entities/vehicle-models';
import type { Vehicle } from '../entities/vehicles';
import type { Person } from '../npc/people';
import type { Marker } from '../ui/mapview';
import { Kit } from '../world/kit';
import type { Building } from '../world/mapdata';
import type { Place, PlaceCat } from '../world/places';
import { routeLength } from '../world/router';
import type { Game } from './game';
import type { Act } from './interact';
import { mechanicGame, shopGame } from './workgames';

export interface Track { title: string; text: string; dist?: number; color?: 'k' | 'p' | 'z' | 's' }
export interface JobInfo { id: string; title: string; icon: string; cats: PlaceCat[]; text: string; pay: string; ask: string }
export const JOBS: JobInfo[] = [
  { id: 'food', title: 'Food delivery', icon: '🛵', cats: ['fastfood', 'restaurant'], text: 'Three hot meals, three front doors. Tips depend on how warm they arrive.', pay: 'about 12 000 Ft', ask: 'Can I deliver for you?' },
  { id: 'courier', title: 'Parcel courier', icon: '📦', cats: ['post'], text: 'Five parcels and a van. No rush, but a quick round earns a bonus.', pay: 'about 24 000 Ft', ask: 'Do you need a courier?' },
  { id: 'taxi', title: 'Taxi driver', icon: '🚕', cats: [], text: 'Pick up residents and drive them smoothly. Work as long as you like.', pay: '4 000 – 12 000 Ft a ride', ask: '' },
  { id: 'bus', title: 'Bus driver', icon: '🚌', cats: [], text: 'Drive a town line and serve six stops, doors on the kerb side.', pay: 'about 21 000 Ft', ask: '' },
  { id: 'shop', title: 'Shop assistant', icon: '🧾', cats: ['grocery', 'bakery', 'cafe'], text: 'Serve eight customers: the right items, the right change.', pay: 'up to 15 000 Ft', ask: 'Do you need help behind the counter?' },
  { id: 'mechanic', title: 'Mechanic', icon: '🔧', cats: ['garage'], text: 'Find the fault, fit the part, tighten the bolts.', pay: 'up to 18 000 Ft', ask: 'Do you need a hand in the workshop?' },
  { id: 'park', title: 'Park keeper', icon: '🌳', cats: ['townhall'], text: 'Collect ten bags of litter around the parks and use the bins.', pay: 'about 11 000 Ft', ask: 'Is there any work for the town?' },
];

interface Stop { x: number; z: number; label: string; b?: Building; who?: Person }
interface Shift { id: string; stops: Stop[]; i: number; t: number; limit: number; earned: number; veh: Vehicle | null; state: string; away: number; pax?: Person; bumps: number; from?: { x: number; z: number }; meshes?: THREE.Object3D[]; bags?: number; hold: number; line?: number }

const litterGeo = (() => { const k = new Kit(); k.add(new THREE.SphereGeometry(0.24, 8, 6), 0x2c2f36, new THREE.Matrix4().makeScale(1, 0.85, 1).setPosition(0, 0.2, 0)); k.cyl(0, 0.38, 0, 0.09, 0.03, 0.12, 0x2c2f36, 6); return k.geo(); })();
const litterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });

/** Paid work. One shift at a time; every shift can be left without a penalty. */
export class Jobs {
  on: Shift | null = null;
  constructor(private g: Game) {
    g.act.extra.push((x, z, _y, add) => this.acts(x, z, add));
    g.markers.push(() => this.markers());
    g.updaters.push((dt) => this.update(dt));
  }
  level(id: string) { return this.g.S.jobs[id] ?? 0; }
  /** pay grows a little with every finished shift */
  factor(id: string) { return 1 + Math.min(10, this.level(id)) * 0.05; }
  where(id: string): { x: number; z: number; name: string } | null {
    const g = this.g, w = g.worldPos(), j = JOBS.find((q) => q.id === id)!;
    if (id === 'taxi') return { x: 868, z: -626, name: 'Taxi rank, railway station' };
    if (id === 'bus') { const s = g.traffic.lines[0]?.stops[0], b = s && g.map.busStops[s.id]; return b ? { x: b.x, z: b.z, name: `Bus terminus, ${s.name}` } : null; }
    return g.places.nearest(w.x, w.z, (p) => j.cats.includes(p.cat) && !!g.town.onDuty(p, 11) && (id !== 'food' || p.building >= 0));
  }
  forPlace(c: PlaceCat) { return JOBS.find((j) => j.cats.includes(c)); }

  /** a random real front door between two distances */
  door(x: number, z: number, min: number, max: number, not: Set<number>): Stop | null {
    const g = this.g, ids = g.idx.buildings.near(x, z, max);
    for (let k = 0; k < 400 && ids.length; k++) {
      const b = g.map.buildings[ids[Math.floor(Math.random() * ids.length)]];
      const d = Math.hypot(b.doorX - x, b.doorZ - z);
      if ((b.type !== 'house' && b.type !== 'apartments') || !b.street || d < min || d > max || not.has(b.id)) continue;
      not.add(b.id);
      return { x: b.doorX + Math.sin(b.doorA) * 0.9, z: b.doorZ + Math.cos(b.doorA) * 0.9, label: `${b.street} ${b.number}`.trim(), b, who: g.town.list.find((p) => p.home === b) };
    }
    return null;
  }
  private vehicle(kind: VKind, x: number, z: number, paint: number) { const s = this.g.parkingNear(x, z), v = this.g.spawnVehicle(kind, s.x, s.z, s.a, 'job', paint); return v; }

  start(id: string, pl?: Place, clerk?: Person | null) {
    const g = this.g;
    if (this.on) return g.hud.toast('Finish or leave your current shift first.', 'warn');
    if (g.races?.on || g.play?.busy) return g.hud.toast('Finish what you are doing first.', 'warn');
    if (id === 'shop') return shopGame(g, pl!, (score) => this.paid('shop', 4000 + score * 11000, `Shift at ${pl!.name}`, clerk));
    if (id === 'mechanic') return mechanicGame(g, (score) => this.paid('mechanic', 5000 + score * 13000, `Workshop shift at ${pl!.name}`, clerk));
    const s: Shift = { id, stops: [], i: 0, t: 0, limit: 0, earned: 0, veh: null, state: 'go', away: 0, bumps: 0, hold: 0 }, at = pl ?? this.where(id)!, used = new Set<number>();
    if (id === 'food' || id === 'courier') {
      let c = { x: at.x, z: at.z };
      for (let k = 0; k < (id === 'food' ? 3 : 5); k++) { const q = this.door(c.x, c.z, 150, id === 'food' ? 750 : 1100, used); if (q) s.stops.push(q), (c = { x: q.x, z: q.z }); }
      s.veh = id === 'food' ? this.vehicle('scooter', at.x, at.z, 0xb8442c) : this.vehicle('van', at.x, at.z, 0x2f5a48);
      if (id === 'courier') g.life.give('csomag', s.stops.length, true);
      this.leg(s);
      g.hud.banner(id === 'food' ? 'Food delivery' : 'Parcel round', id === 'food' ? 'A red scooter is parked nearby. Your own vehicle or your feet work too.' : 'The green van is parked nearby. It is loaded.', 'p');
    } else if (id === 'taxi') {
      const near = g.driving.v?.spec.kind === 'taxi' ? g.driving.v : null;
      s.veh = near ?? this.vehicle('taxi', at.x, at.z, 0xd0b23a);
      s.state = near ? 'call' : 'board';
      g.hud.banner('Taxi shift', near ? 'Waiting for the first call.' : 'Your yellow taxi is waiting in a parking space.', 'p');
      if (!near) g.nav.set(s.veh.pos.x, s.veh.pos.z, 'Your taxi', true);
    } else if (id === 'bus') {
      const L = g.traffic.lines[0], w = g.worldPos();
      let i0 = 0, bd = 1e12;
      L.stops.forEach((q, i) => { const b = g.map.busStops[q.id], d = (b.x - w.x) ** 2 + (b.z - w.z) ** 2; if (d < bd) (bd = d), (i0 = i); });
      s.line = 0;
      for (let k = 1; k <= 6; k++) { const q = L.stops[(i0 + k) % L.stops.length], p = L.path.at(q.s, { i: 0 }); s.stops.push({ x: p.x, z: p.z, label: q.name }); }
      const a = L.path.at(L.stops[i0].s, { i: 0 });
      g.traffic.clearNear(a.x, a.z, 14);
      s.veh = g.spawnVehicle('bus', a.x, a.z, a.h, 'job', 0x23406e);
      s.state = 'board';
      g.nav.set(a.x, a.z, 'Your bus', true);
      g.hud.banner('Bus driver', `${L.name}. Your bus is at the stop, engine warm.`, 'p');
    } else if (id === 'park') {
      s.meshes = [];
      s.bags = 0;
      for (let k = 0; k < 400 && s.meshes.length < 10; k++) {
        const c = pick(Math.random, [[0, 5], [540, 118], [94, 84], [520, 60]]), x = c[0] + (Math.random() - 0.5) * 130, z = c[1] + (Math.random() - 0.5) * 130;
        if (g.idx.buildingGap(x, z, 2) < 1 || g.idx.roadGap(x, z, 3, 11) < 1 || g.water.level(x, z) !== null || s.meshes.some((m) => Math.hypot(m.position.x - x, m.position.z - z) < 9)) continue;
        const q = { x, z };
        if (g.surf.resolve(q, 0.4, g.map.height(x, z) + 0.2, g.map.height(x, z) + 1)) continue;
        const m = new THREE.Mesh(litterGeo, litterMat);
        m.castShadow = true;
        m.position.set(x, g.surf.ground(x, z), z);
        g.scene.add(m);
        s.meshes.push(m);
      }
      g.hud.banner('Park keeper', 'Bags are marked on your map. Three fit in your hands, then find a bin.', 'p');
    }
    this.on = s;
    g.events.emit('job:start', id);
  }
  private leg(s: Shift) {
    const g = this.g, q = s.stops[s.i], w = g.worldPos(), r = g.router.route(w.x, w.z, q.x, q.z, 'drive'), L = r ? routeLength(r) : Math.hypot(q.x - w.x, q.z - w.z) * 1.4;
    s.t = 0;
    s.limit = s.id === 'food' ? 55 + L / 6 : 60 + L / 7;
    s.from = { x: w.x, z: w.z };
    g.nav.set(q.x, q.z, q.label, true);
  }
  private paid(id: string, n: number, why: string, clerk?: Person | null) {
    const g = this.g, pay = Math.round((n * this.factor(id)) / 100) * 100;
    g.S.jobs[id] = this.level(id) + 1;
    g.life.earn(pay, why);
    g.life.stat('shifts');
    if (clerk) g.life.befriend(clerk.id, 6);
    g.life.feel(-0.05, -0.06, 0);
    g.hud.banner('Shift finished', `${g.fmt(pay)} earned. ${this.level(id) < 11 ? 'The next one pays a little more.' : 'You are one of the best here.'}`, 'z');
    g.events.emit('job:done', { id, pay });
  }
  /** forgets the shift without pay (a save is being loaded) */
  abort() {
    const s = this.on, g = this.g;
    this.on = null;
    for (const m of s?.meshes ?? []) g.scene.remove(m);
    for (const v of g.vehicles.list.filter((q) => q.owner === 'job')) g.vehicles.remove(v);
  }
  /** Ends the shift; what has been earned so far is paid out. */
  stop(done = false) {
    const s = this.on, g = this.g;
    if (!s) return;
    this.on = null;
    for (const m of s.meshes ?? []) g.scene.remove(m);
    if (g.nav.target?.auto) g.nav.clear();
    if (s.id === 'courier') g.life.take('csomag', g.life.count('csomag'));
    const v = s.veh;
    if (v) { const gone = () => { if (g.driving.v !== v) g.vehicles.remove(v); }; if (g.driving.v === v) { v.owner = 'share'; if (v.spec.cls === 'bus') g.driving.exit(true), g.later(3, gone); } else g.later(20, gone); }
    if (done || s.earned > 0) this.paid(s.id, s.earned, JOBS.find((j) => j.id === s.id)!.title);
    else g.hud.toast('Shift ended.', 'info');
  }

  private acts(x: number, z: number, add: (a: Act) => void) {
    const s = this.on, g = this.g, foot = g.player.mode === 'foot', drv = g.driving.phase === 'driving' ? g.driving.v : null;
    if (!s) {
      if (!foot) return;
      const t = this.where('taxi')!;
      if (Math.hypot(t.x - x, t.z - z) < 4) add({ key: 'E', d: 0.9, label: 'Start a taxi shift', run: () => this.start('taxi') });
      const b = this.where('bus');
      if (b && Math.hypot(b.x - x, b.z - z) < 3) add({ key: 'X', d: 0.9, label: 'Start a shift as bus driver', run: () => this.start('bus') });
      return;
    }
    const q = s.stops[s.i];
    if ((s.id === 'food' || s.id === 'courier') && q && foot && Math.hypot(q.x - x, q.z - z) < 2.4) add({ key: 'E', d: -1, label: s.id === 'food' ? 'Ring and hand over the food' : 'Ring and deliver the parcel', sub: q.label, run: () => this.deliver(s, q) });
    if (s.id === 'bus' && drv === s.veh && q && Math.hypot(q.x - x, q.z - z) < 13 && Math.abs(drv!.v) < 0.8 && s.state === 'go') add({ key: 'E', d: -1, label: 'Open the doors', sub: q.label, run: () => { s.state = 'doors'; s.hold = 4.5; drv!.doorTarget = 1; g.audio?.door(true); g.player.frozen = true; } });
    if (s.id === 'park' && foot) {
      const m = s.meshes!.find((m) => Math.hypot(m.position.x - x, m.position.z - z) < 1.7);
      if (m && s.bags! < 3) add({ key: 'E', d: -1, label: 'Pick up the bag', run: () => { g.player.ch.play('pick', 0.8); g.scene.remove(m); s.meshes!.splice(s.meshes!.indexOf(m), 1); s.bags!++; s.earned += 450; g.audio?.ui('pick'); } });
      if (s.bags && g.props.sets.bin.closest(x, z, 1.8)) add({ key: 'E', d: -0.5, label: `Throw away ${s.bags} bag${s.bags > 1 ? 's' : ''}`, run: () => { s.earned += 650 * s.bags!; s.bags = 0; g.player.ch.play('pick', 0.8); g.audio?.ui('drop'); if (!s.meshes!.length) this.stop(true); } });
    }
  }
  private deliver(s: Shift, q: Stop) {
    const g = this.g, w = s.from!, d = Math.hypot(q.x - w.x, q.z - w.z), k = clamp(1 - s.t / s.limit, 0, 1);
    g.audio?.ui('bell');
    g.player.ch.play('give', 1);
    const tip = Math.round((k * (s.id === 'food' ? 2200 : 1300) * (0.7 + g.S.comfort * 0.5)) / 50) * 50, base = (s.id === 'food' ? 1700 : 2300) + d * 1.6;
    s.earned += base + tip;
    if (s.id === 'courier') g.life.take('csomag');
    if (q.who) g.life.befriend(q.who.id, 3);
    g.hud.toast(`${q.who ? q.who.name : 'Resident'}: “${k > 0.45 ? pick(Math.random, s.id === 'food' ? ['Still steaming! Köszönöm!', 'That was quick!', 'You saved my evening.'] : ['Already? Wonderful!', 'I have waited for this one.', 'Köszönöm szépen!']) : k > 0 ? 'Thank you, szép napot!' : s.id === 'food' ? 'Hm. Lukewarm. But thanks.' : 'Better late than never.'}”  +${g.fmt(base + tip)}`, 'good', 5200);
    g.life.stat('delivered');
    s.i++;
    if (s.i >= s.stops.length) this.stop(true);
    else this.leg(s);
  }
  private call(s: Shift) {
    const g = this.g, w = g.worldPos(), a = this.door(w.x, w.z, 120, 600, new Set());
    if (!a) return;
    const b = Math.random() < 0.4 ? (() => { const p = pick(Math.random, g.places.list.filter((q) => Math.hypot(q.x - a.x, q.z - a.z) > 500 && Math.hypot(q.x - a.x, q.z - a.z) < 2400)); return p ? { x: p.x, z: p.z, label: p.name } : null; })() : null;
    const road = (q: Stop): Stop => { const e = g.idx.nearestEdge(q.x, q.z, (e) => e.cls >= 4 && e.cls <= 12, 120); return e ? { ...q, x: e.x, z: e.z } : q; };
    const to = b ?? this.door(a.x, a.z, 500, 1900, new Set()) ?? this.door(a.x, a.z, 200, 1900, new Set())!;
    s.pax = a.who ?? g.town.random();
    s.stops = [road(a), road(to)];
    s.i = 0;
    s.state = 'pickup';
    s.bumps = 0;
    g.nav.set(s.stops[0].x, s.stops[0].z, a.label, true);
    g.audio?.ui('phone');
    g.hud.toast(`${s.pax.name} needs a taxi at ${a.label}.`, 'info', 6000);
  }

  private update(dt: number) {
    const s = this.on, g = this.g;
    if (!s) return;
    s.t += dt;
    const drv = g.driving.phase === 'driving' ? g.driving.v : null, inJob = drv === s.veh, w = g.worldPos();
    if (s.id === 'taxi' || s.id === 'bus') {
      if (s.state === 'board') { if (inJob) (s.state = s.id === 'bus' ? 'go' : 'call'), (s.t = 0), s.id === 'bus' && g.nav.set(s.stops[0].x, s.stops[0].z, s.stops[0].label, true); return; }
      s.away = inJob ? 0 : s.away + dt;
      if (s.away > 45) return this.stop();
      if (!inJob) return;
    }
    if (s.id === 'bus') {
      const q = s.stops[s.i];
      if (s.state === 'doors' && (s.hold -= dt) <= 0) {
        s.state = 'go';
        s.veh!.doorTarget = 0;
        g.player.frozen = false;
        g.audio?.door(false);
        const n = 1 + Math.floor(Math.random() * 6);
        s.earned += 2200 + n * 250;
        g.hud.toast(`${n} passenger${n > 1 ? 's' : ''} at ${q.label}  +${g.fmt(2200 + n * 250)}`, 'good', 3000);
        s.i++;
        if (s.i >= s.stops.length) return this.stop(true);
        const r = s.stops[s.i];
        g.nav.set(r.x, r.z, r.label, true);
      }
    }
    if (s.id === 'taxi') {
      if (s.state === 'call' && s.t > 3.5) this.call(s);
      const q = s.stops[s.i], d = q ? Math.hypot(q.x - w.x, q.z - w.z) : 1e9, still = Math.abs(drv?.v ?? 9) < 0.7;
      if (s.state === 'pickup' && d < 13 && still) { s.state = 'in'; s.hold = 1.6; drv!.doorTarget = 1; g.audio?.door(true); }
      else if (s.state === 'in' && (s.hold -= dt) <= 0) {
        drv!.doorTarget = 0;
        g.audio?.door(false);
        s.i = 1;
        s.state = 'ride';
        s.from = { x: w.x, z: w.z };
        s.t = 0;
        const t = s.stops[1];
        g.nav.set(t.x, t.z, t.label, true);
        g.hud.toast(`${s.pax!.first}: “${pick(Math.random, ['Jó napot!', 'Hello!', 'Finally, thank you!'])} To ${t.label}, please.”`, 'info', 5200);
      } else if (s.state === 'ride') {
        if (s.t > 14 && s.t - dt <= 14) g.hud.toast(`${s.pax!.first}: “${pick(Math.random, ['Is it always this busy on Szabadság út?', 'My cousin drives a bus. Very calm person.', 'You can see the viaduct from my office.', 'Do you like it here? I do.'])}”`, 'info', 5000);
        if (d < 14 && still) {
          const L = Math.hypot(w.x - s.from!.x, w.z - s.from!.z), fare = 1500 + L * 4.2, tip = Math.max(0, (s.bumps ? 0 : 1200) + (s.t < 20 + L / 7 ? 900 : 0));
          drv!.doorTarget = 1;
          g.later(1.4, () => (drv!.doorTarget = 0));
          g.life.earn((fare + tip) * this.factor('taxi'), `Fare from ${s.pax!.name}`);
          g.life.befriend(s.pax!.id, s.bumps ? 1 : 4);
          g.hud.toast(`${s.pax!.first}: “${s.bumps > 1 ? 'I will walk next time.' : tip > 1500 ? 'Smooth and fast. Keep the change!' : 'Köszönöm, viszlát!'}”`, s.bumps > 1 ? 'warn' : 'good');
          g.S.jobs.taxi = this.level('taxi') + 0.5;
          g.life.stat('rides');
          g.events.emit('job:done', { id: 'taxi', pay: fare });
          s.state = 'call';
          s.t = 0;
          g.nav.clear();
        }
      }
    }
  }
  bump() { if (this.on) this.on.bumps++; }

  markers(): Marker[] {
    const s = this.on;
    if (!s) return [];
    if (s.id === 'park') return s.meshes!.map((m) => ({ x: m.position.x, z: m.position.z, kind: 'job' }));
    const out: Marker[] = [], q = s.stops[s.i];
    if (s.veh && this.g.driving.v !== s.veh && s.id !== 'taxi') out.push({ x: s.veh.pos.x, z: s.veh.pos.z, kind: 'car', label: 'Work vehicle' });
    if (q && s.state !== 'board' && s.state !== 'call') out.push({ x: q.x, z: q.z, kind: 'job', label: q.label });
    return out;
  }
  track(): Track | null {
    const s = this.on, g = this.g;
    if (!s) return null;
    const w = g.worldPos(), q = s.stops[s.i], dist = q ? Math.hypot(q.x - w.x, q.z - w.z) : undefined, title = JOBS.find((j) => j.id === s.id)!.title, left = Math.max(0, s.limit - s.t);
    if (s.id === 'food' || s.id === 'courier') return { title: `${title}  ${s.i + 1} of ${s.stops.length}`, text: `${q.label}. ${s.id === 'food' ? (left ? `Still hot for ${Math.ceil(left)} s` : 'Getting cold') : left ? `Bonus for ${Math.ceil(left)} s` : 'No bonus left'}`, dist, color: 'p' };
    if (s.id === 'park') return { title, text: s.bags === 3 ? 'Hands full. Find a green bin.' : s.meshes!.length ? `${s.meshes!.length} bags left, carrying ${s.bags}` : 'Take the last bags to a bin.', color: 'p' };
    if (s.state === 'board') return { title, text: s.id === 'bus' ? 'Get into your bus.' : 'Get into your taxi.', color: 'p' };
    if (s.away > 1) return { title, text: `Return to your vehicle within ${Math.ceil(45 - s.away)} s.`, color: 'p' };
    if (s.id === 'bus') return { title: `${title}  ${s.i + 1} of ${s.stops.length}`, text: s.state === 'doors' ? 'Passengers are getting on.' : `Stop at ${q.label}`, dist, color: 'p' };
    return { title, text: s.state === 'call' ? 'Waiting for a call. Leave the taxi to finish.' : s.state === 'ride' ? `Take ${s.pax!.first} to ${q.label}` : `Pick up ${s.pax!.first} at ${q.label}`, dist: s.state === 'call' ? undefined : dist, color: 'p' };
  }
}
