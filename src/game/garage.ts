import { PAINTS, SPECS, type VKind } from '../entities/vehicle-models';
import type { Vehicle } from '../entities/vehicles';
import { h, huf, metres } from '../ui/dom';
import type { Marker } from '../ui/mapview';
import type { Place } from '../world/places';
import type { Game } from './game';
import type { Act } from './interact';
import type { OwnedVehicle } from './state';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** The player's own vehicles: buying, selling, tuning, repairing and calling them. */
export class Garage {
  live = new Map<string, Vehicle>();
  constructor(private g: Game) {
    g.markers.push(() => [...this.live.values()].filter((v) => v !== g.driving.v).map((v): Marker => ({ x: v.pos.x, z: v.pos.z, kind: 'car', label: v.spec.name })));
    g.act.extra.push((x, z, _y, add) => this.workshopAct(x, z, add));
  }
  /** Rebuilds the vehicles of a loaded save. */
  restore() {
    for (const v of this.live.values()) this.g.vehicles.remove(v);
    this.live.clear();
    for (const o of this.g.S.vehicles) this.spawn(o, o.x, o.z, o.h);
  }
  private spawn(o: OwnedVehicle, x: number, z: number, a: number): Vehicle {
    const v = this.g.spawnVehicle(o.kind, x, z, a, 'player', o.paint);
    v.key = o.key;
    v.fuel = o.fuel;
    v.cond = o.cond;
    v.dirt = o.dirt;
    v.tune = { engine: o.engine, tyres: o.tyres };
    this.live.set(o.key, v);
    return v;
  }
  /** writes live vehicle data back into the save */
  store() {
    for (const o of this.g.S.vehicles) {
      const v = this.live.get(o.key);
      if (v) Object.assign(o, { x: v.pos.x, z: v.pos.z, h: v.heading, fuel: v.fuel, cond: v.cond, dirt: v.dirt, paint: v.paint, engine: v.tune.engine, tyres: v.tune.tyres });
    }
  }
  give(kind: VKind, paint: number, x: number, z: number, o: Partial<OwnedVehicle> = {}): Vehicle {
    const s = this.g.parkingNear(x, z), q: OwnedVehicle = { key: `v${Date.now().toString(36)}${this.g.S.vehicles.length}`, kind, paint, fuel: SPECS[kind].tank * 0.6, cond: 1, dirt: 0, engine: 0, tyres: 0, x: s.x, z: s.z, h: s.a, out: true, ...o };
    this.g.S.vehicles.push(q);
    this.g.life.stat('vehicles');
    this.g.events.emit('vehicle', q);
    return this.spawn(q, s.x, s.z, s.a);
  }
  near(v: Vehicle, add: (a: Act) => void) {
    const g = this.g, L = g.life;
    if (v.cond < 0.92 && L.count('szerszam')) add({ key: 'E', d: 0.4, label: 'Repair with the toolbox', sub: `condition ${Math.round(v.cond * 100)}%`, run: () => { L.take('szerszam'); g.player.ch.anim = 'work'; g.routine('Repairing…', 0.3, () => { v.cond = Math.min(1, v.cond + 0.5); L.stat('repairs'); g.hud.toast('Good as… almost new.', 'good'); }); } });
    else if (v.spec.tank && v.fuel < 2 && L.count('kanna')) add({ key: 'E', d: 0.4, label: 'Pour in the fuel can', run: () => { L.take('kanna'); v.fuel = Math.min(v.spec.tank, v.fuel + 10); g.audio?.ui('fuel'); } });
  }

  // ------------------------------------------------------------------ showroom
  showroom(pl: Place, bikes: boolean) {
    const g = this.g, c = g.panels.sheet('showroom', pl.name), kinds: VKind[] = bikes ? ['bicycle', 'mtb', 'scooter'] : ['retro', 'hatch', 'sedan', 'van', 'pickup', 'suv', 'sports', 'moto', 'scooter'], paint: Partial<Record<VKind, number>> = {}, rows = h('div.rows');
    const bar = (t: string, v: number) => h('div', null, h('span', null, t), h('b', null, h('i', { style: { width: `${Math.min(100, v * 100)}%` } })));
    for (const k of kinds) {
      const s = SPECS[k];
      paint[k] = PAINTS[(k.length * 3) % PAINTS.length];
      const sw = h('div.sw.sm'), draw = () => sw.replaceChildren(...PAINTS.map((p) => h(`button${paint[k] === p ? '.on' : ''}` as 'button', { style: { background: hex(p) }, 'aria-label': `Paint ${hex(p)}`, onclick: () => { paint[k] = p; draw(); } })));
      draw();
      rows.append(h('div.vrow', null, h('div', null, h('h5', null, s.name), h('p', null, s.desc), sw), h('div.bars', null, bar('Top speed', s.top / 78), bar('Acceleration', s.acc / 10), bar('Grip', s.grip / 1.4)), h('div.buy', null, h('b', null, huf(s.price)), h('button.btn.go', { onclick: () => {
        if (!g.life.spend(s.price, s.name)) return;
        const v = this.give(k, paint[k]!, pl.x, pl.z);
        g.panels.close();
        g.hud.banner(s.name, 'It is yours. You will find it in a parking space nearby.', 'z');
        g.nav.set(v.pos.x, v.pos.z, s.name);
      } }, 'Buy'))));
    }
    c.append(rows);
  }

  // ------------------------------------------------------------------ own vehicles
  panel() {
    const g = this.g, S = g.S, w = g.worldPos();
    this.store();
    const c = g.panels.sheet('garage', 'Your vehicles');
    if (!S.vehicles.length) c.append(h('p.empty', null, 'You do not own a vehicle yet. Dealers and bike shops sell them, and white and green BiaShare vehicles can be used by anyone for 40 Ft per minute.'), h('button.btn', { onclick: () => { const p = g.places.nearest(w.x, w.z, (q) => q.cat === 'cardealer'); g.panels.close(); if (p) g.nav.set(p.x, p.z, p.name); } }, 'Route to a dealer'));
    for (const o of S.vehicles) {
      const v = this.live.get(o.key)!, s = v.spec, d = Math.hypot(v.pos.x - w.x, v.pos.z - w.z), sell = Math.round((s.price * (0.35 + 0.3 * v.cond) + (o.engine + o.tyres) * s.price * 0.05) / 1000) * 1000, home = g.driving.v === v;
      c.append(h('div.row', null, h('div.ic', null, h('span', { style: { width: '26px', height: '26px', borderRadius: '50%', background: hex(v.paint), border: '2px solid #fff' } })), h('div', null, h('h5', null, s.name), h('p', null, `${metres(d)} away, condition ${Math.round(v.cond * 100)}%${s.tank ? `, ${Math.round(v.fuel)} of ${s.tank} l` : ''}`)), h('div.pr', null, ''), h('div', { style: { display: 'flex', gap: '6px' } },
        h('button.btn', { disabled: home, onclick: () => { g.panels.close(); g.nav.set(v.pos.x, v.pos.z, s.name); } }, 'Locate'),
        h('button.btn', { disabled: home || d < 60 || g.driving.active, onclick: () => { if (!g.life.spend(2500, 'Vehicle delivery')) return; const q = g.parkingNear(w.x, w.z); v.place(q.x, q.z, q.a, g.surf); g.panels.close(); g.nav.set(q.x, q.z, s.name); } }, `Bring it here, ${huf(2500)}`),
        h('button.btn.sec', { disabled: home, onclick: () => { this.live.delete(o.key); g.vehicles.remove(v); S.vehicles.splice(S.vehicles.indexOf(o), 1); g.life.earn(sell, `Sold ${s.name}`); this.panel(); } }, `Sell, ${huf(sell)}`))));
    }
  }

  // ------------------------------------------------------------------ workshop
  private workshopAct(x: number, z: number, add: (a: Act) => void) {
    const g = this.g, v = g.driving.phase === 'driving' ? g.driving.v : null;
    if (!v || Math.abs(v.v) > 3) return;
    const p = g.places.nearest(x, z, (q) => q.cat === 'garage' || (q.cat === 'bikes' && v.spec.cls === 'bike'));
    if (p && Math.hypot(p.x - x, p.z - z) < 17) add({ key: 'E', d: 0.6, label: `Workshop: ${p.name}`, sub: 'repair, tune, repaint', run: () => this.workshop(v, p) });
  }
  workshop(v: Vehicle, p: Place) {
    const g = this.g, L = g.life, s = v.spec, own = v.owner === 'player', c = g.panels.sheet('workshop', p.name, { side: true }), again = () => this.workshop(v, p);
    const row = (t: string, d: string, price: number, on: boolean, run: () => void, label = 'Do it') => h('div.fld', null, h('div.lab', null, t), h('p', { style: { margin: '0 0 8px', color: 'var(--mut)' } }, d), h('button.btn', { disabled: !on, onclick: () => { if (L.spend(price, `${t}, ${s.name}`)) { run(); L.stat('tuned'); again(); } } }, on ? `${label}, ${huf(price)}` : 'Done'));
    const rep = Math.round((3000 + (1 - v.cond) * s.price * 0.07) / 100) * 100, up = (n: number) => Math.round((s.price * 0.055 * (n + 1) + 15000) / 1000) * 1000, stage = (x: number) => Math.round(x * 3);
    c.append(row('Repair', `Condition ${Math.round(v.cond * 100)}%.`, rep, v.cond < 0.985, () => { v.cond = 1; }), row('Wash', 'Inside and out.', 1900, v.dirt > 0.05, () => { v.dirt = 0; }));
    if (own) {
      if (s.tank) c.append(row('Engine tuning', `Stage ${stage(v.tune.engine)} of 3. Better acceleration and top speed.`, up(stage(v.tune.engine)), stage(v.tune.engine) < 3, () => { v.tune.engine = Math.min(1, v.tune.engine + 1 / 3); }, 'Upgrade'));
      c.append(row('Tyres and brakes', `Stage ${stage(v.tune.tyres)} of 3. More grip, shorter braking.`, up(stage(v.tune.tyres)), stage(v.tune.tyres) < 3, () => { v.tune.tyres = Math.min(1, v.tune.tyres + 1 / 3); }, 'Upgrade'));
      const pp = Math.round((s.price * 0.02 + 12000) / 1000) * 1000;
      c.append(h('div.fld', null, h('div.lab', null, `New paint, ${huf(pp)}`), h('div.sw', null, PAINTS.map((q) => h(`button${q === v.paint ? '.on' : ''}` as 'button', { style: { background: hex(q) }, 'aria-label': `Paint ${hex(q)}`, onclick: () => { if (q !== v.paint && L.spend(pp, 'New paint')) { v.setPaint(q); L.stat('painted'); again(); } } })))));
    } else c.append(h('p', { style: { color: 'var(--mut)' } }, 'Tuning and paint are available for your own vehicles.'));
    this.store();
  }
}
