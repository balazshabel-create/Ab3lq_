import * as THREE from 'three';
import { hash2, pick } from '../core/math';
import { Character } from '../entities/character';
import { speaker, talk } from '../npc/dialogue';
import type { Person } from '../npc/people';
import { Room, type RoomKind, type Spot } from '../world/interior';
import type { Building } from '../world/mapdata';
import { CAT_INFO, isOpen, type Place } from '../world/places';
import type { Game } from './game';
import type { Act } from './interact';
import { serve } from './services';
import { STOCK } from './items';

interface Guest { p: Person; ch: Character; x: number; z: number; a: number; clerk: boolean }

/** Everything that happens inside buildings. Rooms live in their own scene, the town keeps running outside. */
export class Indoor {
  scene = new THREE.Scene();
  room: Room | null = null;
  place: Place | null = null;
  home: Building | null = null;
  host: Person | null = null; // resident whose home is being visited
  guests: Guest[] = [];
  back = { x: 0, z: 0, y: 0, h: 0 };
  private busy = false;
  seated: Spot | null = null;
  tvOn = false;
  constructor(private g: Game) {}
  get inside() { return !!this.room; }
  get outside() { return this.back; }

  enterPlace(p: Place) {
    if (!isOpen(p, this.g.S.hour)) { const c = CAT_INFO[p.cat]; this.g.hud.toast(`${p.name} is closed. Open from ${this.g.clock(c.open)} to ${this.g.clock(c.close)}.`, 'warn'); this.g.audio?.ui('no'); return; }
    const kind: RoomKind = p.cat;
    this.go(kind, p.name, p.id + 1, p.id % 5, { x: p.x, z: p.z, h: Math.atan2(p.nx, p.nz) }, () => {
      this.place = p;
      const d = this.g.town.onDuty(p, this.g.S.hour);
      if (d) this.addGuest(d, this.room!.clerk!, true);
      const used = new Set<string>(d ? [d.id] : []), n = Math.min(this.room!.guests.length, 1 + Math.floor(hash2(p.id, this.g.S.day, Math.floor(this.g.S.hour)) * (['restaurant', 'cafe', 'pub', 'church', 'fastfood'].includes(p.cat) ? 6 : 3)));
      const there = this.g.town.list.filter((q) => { if (used.has(q.id)) return false; const s = this.g.town.at(q, this.g.S.day, this.g.S.hour); return s.place === p && (s.kind === 'shop' || s.kind === 'terrace' || (s.kind === 'work' && !!this.g.missions?.wants(q.id))); }).sort((a, b) => (this.g.missions?.wants(b.id) ? 1 : 0) - (this.g.missions?.wants(a.id) ? 1 : 0));
      const spots = [...this.room!.guests].sort(() => Math.random() - 0.5);
      for (let i = 0; i < n; i++) { let q = there.shift() as Person | undefined; for (let k = 0; !q && k < 30; k++) { const c = this.g.town.random(); if (!used.has(c.id) && !this.g.crowd.has(c.id) && this.g.town.at(c, this.g.S.day, this.g.S.hour).kind === 'home') q = c; } if (q) (used.add(q.id), this.addGuest(q, spots[i], false, spots[i].sit)); }
      this.g.events.emit('enter', p);
    });
  }
  enterHome(b: Building, host: Person | null = null) {
    const kind = this.homeKind(b);
    this.go(kind, host ? `${host.family} home` : `${b.street} ${b.number}`, b.id + 11, b.id % 5, { x: b.doorX + Math.sin(b.doorA) * 1.2, z: b.doorZ + Math.cos(b.doorA) * 1.2, h: b.doorA }, () => {
      this.home = b;
      this.host = host;
      if (host) for (const q of this.g.town.list.filter((q) => q.home === b && this.g.town.at(q, this.g.S.day, this.g.S.hour).kind === 'home').slice(0, 3)) this.addGuest(q, this.guests.length === 0 ? this.room!.clerk! : this.room!.guests[this.guests.length - 1] ?? this.room!.clerk!, false, this.guests.length > 0);
      this.g.events.emit('home', b);
    });
  }
  homeKind(b: Building): 'flat' | 'home' | 'villa' { return b.type === 'apartments' || b.area < 85 ? 'flat' : b.area > 210 ? 'villa' : 'home'; }
  private addGuest(p: Person, s: { x: number; z: number; a: number }, clerk: boolean, sit = false) {
    const ch = new Character(p.look), eat = sit && this.place && this.place.cat !== 'church';
    ch.anim = sit ? (eat && p.n % 2 ? 'eat' : 'sit') : clerk && ['garage', 'bakery', 'restaurant', 'fastfood', 'bikes'].includes(this.place?.cat ?? '') ? 'work' : 'move';
    ch.root.position.set(s.x, sit ? 0.02 : 0, s.z);
    ch.root.rotation.y = s.a;
    this.scene.add(ch.root);
    this.guests.push({ p, ch, x: s.x, z: s.z, a: s.a, clerk });
    this.g.crowd.busy.add(p.id);
    const a = this.g.crowd.has(p.id);
    if (a) this.g.crowd.remove(a);
  }
  private go(kind: RoomKind, name: string, seed: number, style: number, at: { x: number; z: number; h: number }, then: () => void) {
    if (this.busy) return;
    this.busy = true;
    const g = this.g, p = g.player;
    g.hud.fade(true, name);
    p.frozen = true;
    g.audio?.door(true);
    g.later(0.36, () => {
      this.back = { x: at.x, z: at.z, y: g.surf.ground(at.x, at.z), h: at.h };
      this.room = new Room(kind, name, seed, style);
      this.scene.add(this.room.group);
      this.scene.environment = g.scene.environment;
      this.scene.environmentIntensity = 0.35;
      p.mode = 'interior';
      p.groundFn = () => 0;
      p.collideFn = (q, r) => this.room!.resolve(q, r);
      this.scene.add(p.ch.root);
      p.teleport(0, 1.1, 0, 0);
      g.rig.snap(p.pos, 0);
      then();
      p.frozen = false;
      this.busy = false;
      g.hud.fade(false);
      g.audio?.room(kind);
    });
  }
  /** back to the street at once, whatever is going on */
  abort() { this.busy = false; if (this.room) this.leave(true); this.busy = false; }
  leave(instant = false) {
    if (!this.room || this.busy) return;
    const g = this.g, p = g.player, out = () => {
      for (const q of this.guests) this.scene.remove(q.ch.root), q.ch.dispose(), g.crowd.busy.delete(q.p.id), g.crowd.hidden.set(q.p.id, g.S.hour + 0.4);
      this.guests = [];
      this.scene.remove(this.room!.group);
      this.room!.dispose();
      this.room = null;
      this.place = this.home = this.host = null;
      this.seated = null;
      this.tvOn = false;
      p.mode = 'foot';
      p.groundFn = p.collideFn = null;
      p.frozen = false;
      g.scene.add(p.ch.root);
      p.teleport(this.back.x, this.back.z, this.back.y, this.back.h);
      g.rig.snap(p.pos, this.back.h);
      this.busy = false;
      g.hud.fade(false);
      g.audio?.room(null);
      g.events.emit('leave', null);
    };
    if (instant) return out();
    this.busy = true;
    p.frozen = true;
    g.audio?.door(false);
    g.hud.fade(true);
    g.later(0.36, out);
  }

  sit(s: Spot, anim: 'sit' | 'eat' = 'sit') {
    const p = this.g.player, y = (s.y ?? 0.45) - 0.45;
    p.frozen = true;
    this.seated = s;
    p.mode = 'seat';
    p.pos.set(s.x, y, s.z);
    p.heading = s.a;
    p.ch.anim = anim;
    p.speed = p.ch.speed = 0;
    p.sync();
  }
  stand() {
    const p = this.g.player, s = this.seated;
    if (!s) return;
    this.seated = null;
    p.mode = 'interior';
    p.frozen = false;
    p.ch.anim = 'move';
    const q = { x: s.x + Math.sin(s.a) * 0.55, z: s.z + Math.cos(s.a) * 0.55 };
    this.room!.resolve(q, 0.28);
    p.teleport(q.x, q.z, 0, s.a);
  }

  /** Actions offered at the current position. */
  acts(): Act[] {
    const R = this.room!, p = this.g.player.pos, out: Act[] = [], g = this.g;
    if (this.busy) return out;
    if (this.seated) { out.push({ key: 'E', d: 0, label: 'Stand up', run: () => this.stand() }); if (this.seated.act === 'bed') return []; const food = g.quickFood(); if (food) out.push({ key: 'X', d: 0, label: `Have ${food.name.toLowerCase()}`, run: () => g.life.consume(food.id) }); return out; }
    for (const s of R.spots) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < s.r) { const lab = this.label(s); if (lab) out.push({ key: 'E', d: d / s.r + (s.act === 'exit' ? 0.15 : 0), label: lab, sub: s.sub, run: () => this.use(s) }); } }
    for (const q of this.guests) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < (q.clerk ? 2.6 : 1.7)) out.push({ key: q.clerk ? 'X' : 'E', d: d / 1.7 + 0.05, label: `Talk to ${q.p.first}`, sub: q.p.job, run: () => this.talk(q) }); }
    return out;
  }
  private label(s: Spot): string | null {
    if (this.host && ['bed', 'shower', 'wardrobe', 'cook', 'fridge'].includes(s.act)) return null; // guests keep their hands off
    if (s.act === 'counter' && !this.guests.some((q) => q.clerk)) return 'Nobody at the counter';
    if (s.act === 'tv') return this.tvOn ? 'Switch the TV off' : 'Switch the TV on';
    return s.label;
  }
  talk(q: Guest) {
    q.ch.anim = q.ch.anim === 'sit' || q.ch.anim === 'eat' ? q.ch.anim : 'talk';
    this.g.startDialog(speaker(this.g, q.p), talk(this.g, q.p, true, q.clerk ? this.place : null), () => { if (q.ch.anim === 'talk') q.ch.anim = 'move'; }, q.p);
  }
  private use(s: Spot) {
    const g = this.g, L = g.life, clerk = this.guests.find((q) => q.clerk);
    switch (s.act) {
      case 'exit': return this.leave();
      case 'counter': case 'browse': {
        const c = this.place!.cat;
        if (!clerk) return g.hud.toast('The assistant is away for a moment.', 'warn');
        if (serve(g, this.place!, clerk.p)) return;
        return void ((STOCK[c]?.length ?? 0) ? g.panels.shop(this.place!, clerk.p) : this.talk(clerk));
      }
      case 'wardrobe': return s.data === 'shop' ? g.panels.wardrobe(true, clerk?.p) : g.panels.wardrobe(false);
      case 'seat': this.sit(s, this.place && ['cafe', 'restaurant', 'pub', 'fastfood'].includes(this.place.cat) ? 'eat' : 'sit'); return L.feel(0, 0.01, 0.04);
      case 'sofa': this.sit(s); return L.feel(0, 0.03, 0.1);
      case 'tv': { this.tvOn = !this.tvOn; const m = this.room!.group.getObjectByName('tv') as THREE.Mesh | undefined; if (m) (m.material as THREE.MeshBasicMaterial).color.setHex(this.tvOn ? 0x7ab0d8 : 0x1c2830); return; }
      case 'bed': return g.sleep(s);
      case 'shower': return g.routine('Taking a shower…', 0.3, () => { L.feel(0, 0.05, 0.4); g.hud.toast('Fresh and clean.', 'good'); });
      case 'fridge': return g.panels.fridge();
      case 'cook': return g.panels.cook();
      case 'read': return this.place ? g.panels.history() : g.routine('Reading…', 0.8, () => { L.feel(0, 0.04, 0.22); g.life.stat('read'); g.hud.toast('A chapter later you feel calmer.', 'good'); });
      case 'treadmill': case 'train': return this.gym(s);
      case 'stage': return g.routine('Performing…', 0.5, () => { const pay = 1500 + Math.round(Math.random() * 40) * 100; g.player.ch.play('cheer', 2); L.feel(-0.02, -0.08, 0.15); if (g.once('stage')) L.earn(pay, 'Open stage collection'); else g.hud.toast('The audience has already heard your best songs today.', 'info'); });
      case 'piano': return g.routine('Playing…', 0.5, () => L.feel(0, 0, 0.3), 'piano');
      case 'altar': return g.routine('…', 0.25, () => L.feel(0, 0.03, 0.25));
      case 'candle': if (L.spend(200, 'Candle')) (L.feel(0, 0, 0.12), g.hud.toast('A small light for someone you miss.', 'info')); return;
      case 'exhibit': g.events.emit('exhibit', s.data); return g.hud.toast(['“The bridge builders, 1883”. A hundred workers pose in front of the first pier.', '“Harvest on the Bia fields”. The castle roof shows behind the trees.', '“Winter at the station”. Steam, snow and one impatient dog.'][s.data], 'info', 7000);
      case 'horse': L.feel(0, 0, 0.06); return g.hud.toast(pick(Math.random, ['Soft nose, warm breath.', 'It checks your pockets for apples.', 'The horse seems to approve of you.']), 'info');
      case 'lift': return void (this.place ? g.jobs?.start('mechanic', this.place, clerk?.p) : 0);
      case 'bank': return g.panels.atm();
    }
  }
  private gym(s: Spot) {
    const g = this.g;
    if (g.S.stats.gymDay !== g.S.day) { if (!g.life.spend(1800, 'Gym day pass')) return; g.S.stats.gymDay = g.S.day; }
    const p = g.player;
    p.pos.set(s.x, s.y ?? 0, s.z);
    p.heading = s.a;
    p.sync();
    g.routine('Training…', 0.7, () => { g.life.feel(-0.08, -0.1, 0.12); g.life.stat('training'); g.S.stats.fitness = Math.min(100, (g.S.stats.fitness ?? 0) + 4); g.hud.toast(`Fitness ${g.S.stats.fitness}: sprinting costs less stamina.`, 'good'); }, s.act === 'treadmill' ? 'run' : 'lift');
  }

  update(dt: number) {
    const R = this.room;
    if (!R) return;
    R.light((this.g.scene.fog as THREE.FogExp2 | null)?.color ?? new THREE.Color(0.7, 0.8, 0.95), 1 - this.g.sky.night);
    const p = this.g.player.pos;
    for (const q of this.guests) { const d = Math.hypot(q.x - p.x, q.z - p.z); q.ch.lookAt(d < 3.2 ? p.x : null, p.z, q.a, dt); q.ch.speed = 0; q.ch.update(dt); }
    if (this.place && !this.busy && !isOpen(this.place, this.g.S.hour) && !this.g.dialog.open && !this.g.panels.open) { this.g.hud.toast(`${this.place.name} is closing for the day.`, 'info'); this.leave(); }
  }
}
