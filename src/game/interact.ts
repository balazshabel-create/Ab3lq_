import { pick } from '../core/math';
import type { Vehicle } from '../entities/vehicles';
import { speaker, talk } from '../npc/dialogue';
import type { Building } from '../world/mapdata';
import { CAT_EN, CAT_INFO, isOpen } from '../world/places';
import type { Game } from './game';

export interface Act { key: 'E' | 'F' | 'X'; d: number; label: string; sub?: string; run: () => void }
export type Provider = (x: number, z: number, y: number, add: (a: Act) => void) => void;

/** Finds what can be done here and now. Other systems register extra providers. */
export class Interact {
  extra: Provider[] = [];
  constructor(private g: Game) {}
  private house(x: number, z: number): Building | null {
    let b: Building | null = null, d = 1.9;
    for (const id of this.g.idx.buildings.near(x, z, 14)) { const q = this.g.map.buildings[id]; if ((q.type !== 'house' && q.type !== 'apartments') || !q.street) continue; const e = Math.hypot(q.doorX + Math.sin(q.doorA) * 0.9 - x, q.doorZ + Math.cos(q.doorA) * 0.9 - z); if (e < d) (d = e), (b = q); }
    return b;
  }
  /** Everything reachable, best option first per key. */
  collect(): Act[] {
    const g = this.g, p = g.player, x = p.pos.x, z = p.pos.z, y = p.pos.y, out: Act[] = [], add = (a: Act) => { out.push(a); };
    if (g.indoor.inside) return g.indoor.acts();
    if (g.driving.phase === 'driving') return this.inVehicle(add, out);
    if (g.driving.active || p.swimming || g.transit.riding) return g.transit.riding ? g.transit.acts() : out;
    if (p.mode === 'seat') { const food = g.quickFood(); add({ key: 'X', d: 0, label: 'Stand up', run: () => g.standUp() }); if (food) add({ key: 'E', d: 0, label: `Have ${food.name.toLowerCase()}`, run: () => { g.life.consume(food.id); } }); return out; }
    if (p.mode !== 'foot' || p.frozen) return out;
    for (const f of this.extra) f(x, z, y, add);
    // people first: they are what you usually look at
    const a = g.crowd.nearest(x, z, 2.3);
    if (a && a.mode !== 'dodge') { const f = (a.pos.x - x) * Math.sin(p.heading) + (a.pos.z - z) * Math.cos(p.heading); if (f > -0.5) add({ key: 'E', d: Math.hypot(a.pos.x - x, a.pos.z - z) * 0.45, label: `Talk to ${g.S.rel[a.p.id]?.met ? a.p.first : a.p.female ? 'her' : 'him'}`, run: () => { g.crowd.startTalk(a); g.startDialog(speaker(g, a.p), talk(g, a.p), () => { if (a.mode === 'talk') g.crowd.endTalk(a); }, a.p, a); } }); }
    for (const q of g.places.near(x, z, 3)) { const d = Math.hypot(q.x - x, q.z - z); if (d < 1.9) { const open = isOpen(q, g.S.hour), c = CAT_INFO[q.cat]; add({ key: 'E', d, label: open ? `Enter ${q.name}` : `${q.name} (closed)`, sub: open ? CAT_EN[q.cat] : `opens ${g.clock(c.open)}`, run: () => g.indoor.enterPlace(q) }); } }
    const b = this.house(x, z);
    if (b && !g.estate?.door(b, add)) this.knock(b, add);
    for (const m of g.places.atms) if (Math.hypot(m.x + m.nx * 0.9 - x, m.z + m.nz * 0.9 - z) < 1.3) add({ key: 'E', d: 0.7, label: 'Use the cash machine', run: () => g.panels.atm() });
    const bus = g.traffic.buses.find((q) => q.veh.mesh.visible && q.bus!.dwell > 0.8 && Math.hypot(q.veh.pos.x - x, q.veh.pos.z - z) < 8 && [2.9, -0.2].some((o) => { const [dx, dz] = q.veh.local(-1.9, o + 1); return Math.hypot(dx - x, dz - z) < 3; }));
    if (bus) add({ key: 'E', d: 0.1, label: 'Board the bus', sub: '250 Ft', run: () => g.transit.board(bus) });
    else for (let i = 0; i < g.map.busStops.length; i++) { const s = g.map.busStops[i]; if (Math.abs(s.x - x) < 2 && Math.abs(s.z - z) < 2) { add({ key: 'E', d: 1.4, label: 'Read the timetable', run: () => { const l = g.traffic.nextBus(i), names = [...new Set(l.map((q) => q.line))]; g.panels.stop(s.name, l, names.map((n) => ({ line: n, names: g.traffic.lines.find((q) => q.name === n)!.stops.map((q) => q.name) })), () => g.routine('Waiting for the bus…', 0.2, () => { g.traffic.hurry(i); })); } }); break; } }
    const sets = g.props.sets;
    if (sets.spring.closest(x, z, 1.9)) add({ key: 'E', d: 1, label: 'Drink from the spring', run: () => { p.ch.play('eat', 1.4); g.life.feel(0, 0.06, 0.03); g.audio?.ui('splash'); } });
    if (sets.board.closest(x, z, 1.8) || sets.guide.closest(x, z, 1.5)) add({ key: 'E', d: 1.2, label: 'Read the trail board', run: () => g.readBoard() });
    const sw = sets.swing.closest(x, z, 2.2);
    if (sw) add({ key: 'E', d: 1.3, label: 'Use the swing', run: () => g.swing(sw) });
    const c = sets.climb.closest(x, z, 2.6);
    if (c) add({ key: 'E', d: 1.6, label: 'Work out here', run: () => { p.ch.anim = 'exercise'; g.routine('', 0.25, () => { g.life.feel(-0.02, -0.03, 0.06); g.life.stat('training'); g.S.stats.fitness = Math.min(100, (g.S.stats.fitness ?? 0) + 1); }, 'exercise'); } });
    const s = g.props.nearSeat(x, z, 1.25);
    if (s) add({ key: 'X', d: Math.hypot(s.x - x, s.z - z), label: 'Sit down', run: () => g.sitDown(s) });
    const v = g.vehicles.nearest(x, z, 2.6);
    if (v) this.vehicle(v, add);
    else if (g.vehicles.nearestParked(x, z, 0.9) && out.length === 0) add({ key: 'F', d: 1, label: 'Locked', sub: 'this car belongs to a resident', run: () => g.audio?.ui('no') });
    return out;
  }
  private vehicle(v: Vehicle, add: (a: Act) => void) {
    const g = this.g, bike = v.spec.cls === 'bike';
    if (v.owner === 'mission') return;
    add({ key: 'F', d: 0, label: `${bike ? 'Ride' : 'Drive'} ${v.spec.name}`, sub: v.owner === 'share' ? 'BiaShare, 40 Ft per minute' : v.owner === 'player' ? 'yours' : v.owner === 'job' ? 'work vehicle' : '', run: () => { if (v.owner === 'share' && g.S.money < 200) return g.hud.toast('BiaShare needs at least 200 Ft on your account.', 'warn'); g.standUp(); g.driving.enter(v); } });
    g.garage?.near(v, add);
  }
  private knock(b: Building, add: (a: Act) => void) {
    const g = this.g, fam = g.town.list.filter((q) => q.home === b);
    if (!fam.length) return;
    add({ key: 'E', d: 1.3, label: 'Knock on the door', sub: `${fam[0].family} family`, run: () => {
      g.audio?.ui('knock');
      const at = fam.filter((q) => { const k = g.town.at(q, g.S.day, g.S.hour).kind; return !g.crowd.has(q.id) && (k === 'home' || (k === 'away' && g.missions?.wants(q.id))); });
      if (!at.length) return g.hud.toast('Nobody answers.', 'info');
      const want = at.find((m) => g.missions?.wants(m.id));
      const q = want ?? at.sort((m, n) => g.life.relOf(n.id) - g.life.relOf(m.id))[0], v = g.life.relOf(q.id), late = g.S.hour < 7 || g.S.hour > 21.5;
      if (late && v < 75 && !want) { if (v > 0) g.life.befriend(q.id, -2); return g.hud.toast(`“Do you know what time it is?!” ${q.first} closes the door.`, 'warn'); }
      if (v >= 30) return g.indoor.enterHome(b, q);
      g.startDialog(speaker(g, q), talk(g, q, true), undefined, q);
    } });
  }
  private inVehicle(add: (a: Act) => void, out: Act[]): Act[] {
    const g = this.g, v = g.driving.v!, slow = Math.abs(v.v) < 4;
    if (slow) add({ key: 'F', d: 0, label: v.spec.cls === 'bike' ? 'Get off' : 'Get out', run: () => g.driving.exit() });
    for (const f of this.extra) f(v.pos.x, v.pos.z, v.pos.y, add);
    if (slow && v.spec.fuel && v.spec.tank) {
      const s = g.props.sets;
      if (s.pump.closest(v.pos.x, v.pos.z, 4.6) && v.fuel < v.spec.tank - 0.5) { const need = v.spec.tank - v.fuel, n = Math.min(need, g.S.money / 620); add({ key: 'E', d: 0.5, label: 'Fill up', sub: `${n.toFixed(0)} l, ${g.fmt(n * 620)}`, run: () => { if (n < 0.5) return g.hud.toast('You cannot afford petrol right now.', 'warn'); if (g.life.spend(n * 620, 'Petrol')) (v.fuel += n), g.audio?.ui('fuel'), g.hud.toast(pick(Math.random, ['Tank topped up.', 'Ready for the road.']), 'good'); } }); }
      const w = g.places.nearest(v.pos.x, v.pos.z, (q) => q.cat === 'carwash');
      if (w && Math.hypot(w.x - v.pos.x, w.z - v.pos.z) < 14 && v.dirt > 0.1) add({ key: 'E', d: 0.8, label: 'Wash the car', sub: '1 900 Ft', run: () => { if (g.life.spend(1900, 'Car wash')) (v.dirt = 0), g.audio?.ui('splash'), g.hud.toast('Spotless.', 'good'); } });
    }
    return out;
  }
}
