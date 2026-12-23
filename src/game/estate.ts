import * as THREE from 'three';
import { h, huf } from '../ui/dom';
import type { Marker } from '../ui/mapview';
import { textPlane } from '../world/kit';
import type { Building } from '../world/mapdata';
import type { Game } from './game';
import type { Act } from './interact';

export interface Property { id: string; b: Building; title: string; area: string; price: number; rent: number; text: string }
/** where to look for a free house, what to call the quarter, price factor, wanted floor area */
const WANTED: [number, number, string, number, number, string][] = [
  [60, -40, 'Fő tér', 1.05, 90, 'Two minutes from the square, the town hall and the bus.'], [430, -430, 'Torbágy, old centre', 0.95, 110, 'A long village house below the church.'], [-930, 1190, 'Bia, old centre', 1, 120, 'Thick walls, cool rooms and the castle around the corner.'],
  [840, -560, 'Station quarter', 0.85, 80, 'You will know the timetable by heart.'], [700, 380, 'By the viaduct', 1.3, 130, 'The bridges fill the kitchen window.'], [-1080, 1500, 'Lake shore, Bia', 1.25, 120, 'Herons for neighbours.'], [1250, 880, 'Iharos', 1.35, 180, 'The forest starts behind the garden gate.'],
  [-560, 3900, 'Peca-tó', 0.6, 60, 'A weekend cabin by the anglers’ lake.'], [-300, 700, 'Between Bia and Torbágy', 0.9, 100, 'A quiet street with walnut trees.'], [250, -900, 'Upper Torbágy', 1.15, 160, 'Big sky, long view to the south.'], [-1500, 900, 'Bia, west end', 0.8, 90, 'Last street before the fields.'], [1100, 250, 'Forest road', 1.45, 240, 'A villa with more rooms than ideas.'],
];

/** Homes that can be rented, bought or let. Every address is a real building of the map without fictional residents. */
export class Estate {
  list: Property[] = [];
  private by = new Map<number, Property>();
  group = new THREE.Group();
  constructor(private g: Game) {
    const taken = new Set(g.town.list.map((p) => p.home.id));
    WANTED.forEach(([x, z, area, f, want, text], i) => {
      let b: Building | null = null, bs = 1e9;
      for (const id of g.idx.buildings.near(x, z, 420)) {
        const q = g.map.buildings[id];
        if ((q.type !== 'house' && q.type !== 'apartments') || !q.street || taken.has(q.id) || this.by.has(q.id) || q.area < 45) continue;
        const s = Math.hypot(q.cx - x, q.cz - z) + Math.abs(q.area - want) * 1.6;
        if (s < bs) (bs = s), (b = q);
      }
      if (!b) return;
      const price = Math.round((b.area * 52000 * f + 1.2e6) / 50000) * 50000, p: Property = { id: `home${i}`, b, title: `${b.street} ${b.number}`.trim(), area, price, rent: Math.round(price / 1100 / 100) * 100, text };
      this.by.set(b.id, p);
      this.list.push(p);
    });
    g.scene.add(this.group);
    this.signs();
    g.markers.push(() => this.list.filter((p) => g.S.homes[p.id]).map((p): Marker => ({ x: p.b.doorX, z: p.b.doorZ, kind: 'home', label: p.title })));
    g.events.on('day', () => this.midnight());
  }
  /** wooden boards in front of homes that are on offer */
  signs() {
    this.group.clear();
    for (const p of this.list) {
      if (this.g.S.homes[p.id]) continue;
      const b = p.b, s = textPlane('ELADÓ · KIADÓ', 1.15, 0.5, '#1c4d8c', '#ffffff'), a = b.doorA, x = b.doorX + Math.sin(a) * 1.5 + Math.cos(a) * 1.7, z = b.doorZ + Math.cos(a) * 1.5 - Math.sin(a) * 1.7, y = this.g.map.height(x, z), o = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 0.9 }));
      post.position.y = 0.75;
      s.position.set(0, 1.3, 0.05);
      const back = s.clone();
      back.position.z = -0.05;
      back.rotation.y = Math.PI;
      o.add(post, s, back);
      o.position.set(x, y, z);
      o.rotation.y = a;
      this.group.add(o);
    }
  }
  door(b: Building, add: (a: Act) => void): boolean {
    const p = this.by.get(b.id), g = this.g;
    if (!p) return false;
    const t = g.S.homes[p.id];
    if (!t) add({ key: 'E', d: 1, label: 'Look at this home', sub: `${huf(p.rent)} a day or ${huf(p.price)}`, run: () => this.offer(p) });
    else if (t.how === 'let') add({ key: 'E', d: 1, label: 'Your rental property', sub: 'tenants live here', run: () => this.offer(p) });
    else { add({ key: 'E', d: 1, label: 'Go inside', sub: 'your home', run: () => g.indoor.enterHome(b) }); add({ key: 'X', d: 1, label: 'Property papers', run: () => this.offer(p) }); }
    return true;
  }
  offer(p: Property) {
    const g = this.g, L = g.life, S = g.S, t = S.homes[p.id], c = g.panels.sheet('home', p.title, { small: true }), kind = g.indoor.homeKind(p.b), again = () => { this.signs(); g.panels.close(); };
    const btn = (label: string, cls: string, run: () => void) => h(`button.btn${cls}` as 'button', { onclick: run }, label);
    c.append(h('p', null, `${p.area}. ${p.text}`), h('div.stat', null, h('div', null, h('b', null, `${Math.round(p.b.area)} m²`), h('span', null, kind === 'villa' ? 'villa' : kind === 'flat' ? 'small home' : 'family house')), h('div', null, h('b', null, huf(p.price)), h('span', null, 'to buy')), h('div', null, h('b', null, huf(p.rent)), h('span', null, 'rent per day'))), h('p', { style: { color: 'var(--mut)' } }, !t ? 'A home gives you a bed, a kitchen, a wardrobe and a parking space for your vehicles.' : t.how === 'own' ? 'This home belongs to you.' : t.how === 'let' ? `Tenants pay you ${huf(Math.round(p.rent * 0.6))} every day.` : `Rented. ${huf(p.rent)} is due every midnight.`));
    const row = h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } });
    if (!t) row.append(btn(`Rent for ${huf(p.rent)} a day`, '', () => { if (L.spend(p.rent, `Rent, ${p.title}`)) this.take(p, 'rent'), again(); }), btn(`Buy for ${huf(p.price)}`, '.go', () => { if (L.spend(p.price, `Bought ${p.title}`)) this.take(p, 'own'), again(); }));
    if (t?.how === 'rent') row.append(btn(`Buy for ${huf(p.price)}`, '.go', () => { if (L.spend(p.price, `Bought ${p.title}`)) this.take(p, 'own'), again(); }), btn('Give notice', '.sec', () => { delete S.homes[p.id]; again(); }));
    if (t?.how === 'own') row.append(btn('Let it to tenants', '', () => { t.how = 'let'; again(); g.hud.toast(`Tenants move in and pay ${huf(Math.round(p.rent * 0.6))} a day.`, 'good'); }), btn(`Sell for ${huf(p.price * 0.94)}`, '.sec', () => { delete S.homes[p.id]; L.earn(p.price * 0.94, `Sold ${p.title}`); again(); }));
    if (t?.how === 'let') row.append(btn('End the tenancy', '', () => { t.how = 'own'; again(); }));
    c.append(row);
  }
  private take(p: Property, how: 'own' | 'rent') {
    const first = !Object.keys(this.g.S.homes).length;
    this.g.S.homes[p.id] = { how, paidTo: this.g.S.day };
    this.g.hud.banner(first ? 'A place of your own' : 'New keys', `${p.title}, ${p.area}`, 'z');
    this.g.life.stat(how === 'own' ? 'bought' : 'rented');
    this.g.events.emit('property', p);
  }
  /** rent, tenants and unpaid bills */
  private midnight() {
    const S = this.g.S, L = this.g.life;
    for (const p of this.list) {
      const t = S.homes[p.id];
      if (t?.how === 'let') { L.earn(p.rent * 0.6, `Rent from ${p.title}`, true); continue; }
      if (t?.how !== 'rent') continue;
      if (S.money < p.rent && S.bank >= p.rent) (S.bank -= p.rent), (S.money += p.rent);
      if (S.money >= p.rent) L.spend(p.rent, `Rent, ${p.title}`), (t.paidTo = S.day);
      else if (S.day - t.paidTo >= 3) { delete S.homes[p.id]; this.signs(); this.g.hud.toast(`The landlord ended your lease at ${p.title} after three unpaid days.`, 'bad', 8000); }
      else this.g.hud.toast(`Rent for ${p.title} is overdue: ${huf(p.rent)}.`, 'warn', 7000);
    }
  }
}
