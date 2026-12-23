import * as THREE from 'three';
import { hash2, pick } from '../core/math';
import { Character, randomLook } from '../entities/character';
import type { Vehicle } from '../entities/vehicles';
import type { Actor } from '../npc/crowd';
import type { Person } from '../npc/people';
import type { Node_, Option } from '../ui/dialog';
import type { Marker } from '../ui/mapview';
import { Kit, textPlane } from '../world/kit';
import { LANDMARKS } from '../world/landmarks';
import type { Game } from './game';

export interface TownEvent { id: string; title: string; icon: string; days: number[]; from: number; to: number; text: string; at: () => { x: number; z: number } | null }
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The weekly calendar of the town and small surprises on the street. */
export class Happenings {
  events: TownEvent[];
  private market = new THREE.Group();
  private vendors: Character[] = [];
  private t = 70;
  enc: { kind: 'wallet' | 'car' | 'tourist'; x: number; z: number; t: number; mesh?: THREE.Object3D; veh?: Vehicle; ch?: Character; p?: Person; a?: Actor; lm?: number } | null = null;
  constructor(private g: Game) {
    const lm = (id: string) => () => LANDMARKS.find((l) => l.id === id)!;
    const square = () => ({ x: 14, z: 4 });
    this.events = [
      { id: 'market', title: 'Farmers’ market', icon: '🧺', days: [0, 2, 5], from: 7, to: 13, text: 'Honey, apples, bread and gossip on Fő tér.', at: square },
      { id: 'contest', title: 'Fishing contest', icon: '🎣', days: [1, 6], from: 6, to: 11, text: 'The heaviest fish caught at any pier wins 25 000 Ft. Three kilos is the bar.', at: () => g.props.piers[0] ?? null },
      { id: 'concert', title: 'Concert in the culture house', icon: '🎻', days: [2, 4, 5], from: 18, to: 22, text: 'Live music in the Juhász Ferenc culture house. Tickets 2 500 Ft.', at: () => { const p = this.culture(); return p ? { x: p.x, z: p.z } : null; } },
      { id: 'match', title: 'Town football', icon: '⚽', days: [3, 6], from: 15, to: 19, text: 'Penalties decide everything: three of five wins 9 000 Ft.', at: () => g.props.pitches.filter((q) => q.goals.length && q.sport !== 'basketball').sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0] ?? null },
      { id: 'hike', title: 'Guided hike', icon: '🥾', days: [5, 6], from: 8, to: 12, text: 'Three viewpoints with a local guide. Meet at the foot of the hundred steps.', at: () => { const l = lm('szazlepcso')(); return { x: l.x - 60, z: l.z - 130 }; } },
      { id: 'race', title: 'Night GP, double prize', icon: '🏁', days: [4], from: 18, to: 24, text: 'The industrial park race pays twice tonight.', at: () => g.races?.starts.find((s) => s.def.id === 'gp') ?? null },
    ];
    this.stalls();
    g.scene.add(this.market);
    g.act.extra.push((x, z, _y, add) => this.acts(x, z, add));
    g.updaters.push((dt) => this.update(dt));
    g.markers.push(() => this.markers());
    g.events.on('fish', (p) => { if (this.live('contest') && p.w >= 3 && g.once('contest')) { g.life.earn(25000, 'Fishing contest'); g.hud.banner('Contest winner', `${p.w} kg is the catch of the day.`, 'z'); g.life.stat('events'); } });
    g.events.on('penalties', (n) => { if (this.live('match') && n >= 3 && g.once('match')) { g.life.earn(9000, 'Town football'); g.life.stat('events'); } });
    g.events.on('race', (p) => { if (this.live('race') && p.id === 'gp' && p.place === 1 && g.once('gp2')) g.life.earn(45000, 'Double prize night'); });
  }
  private culture() { return this.g.places.list.filter((p) => p.cat === 'culture').sort((a, b) => Math.hypot(a.x - 94, a.z - 84) - Math.hypot(b.x - 94, b.z - 84))[0]; }
  live(id: string) { const e = this.events.find((q) => q.id === id)!, S = this.g.S; return e.days.includes((S.day - 1) % 7) && S.hour >= e.from && S.hour < e.to; }
  when(e: TownEvent) { return `${e.days.map((d) => WD[d]).join(', ')} ${this.g.clock(e.from)} – ${this.g.clock(e.to)}`; }

  private stalls() {
    const k = new Kit(), g = this.g, cols = [0xb8433a, 0x2f7a46, 0xd0a030, 0x2f5a88, 0x8c4a78];
    for (let i = 0; i < 5; i++) {
      const x = -6 + i * 5.2, z = i % 2 ? 1.2 : 0, w = 0x8a6240;
      k.box(x, 0.85, z, 3, 0.08, 1.2, w).box(x, 0.42, z, 2.8, 0.8, 1, 0xb89468);
      for (const s of [-1.4, 1.4]) for (const q of [-0.55, 0.55]) k.box(x + s, 1.25, z + q, 0.07, 2.5, 0.07, w);
      for (let q = 0; q < 6; q++) k.box(x - 1.35 + q * 0.54, 2.55, z, 0.54, 0.05, 1.7, q % 2 ? 0xf4f0e4 : cols[i], 0, 0, 0.12);
      for (let q = 0; q < 12; q++) k.add(new THREE.SphereGeometry(0.11 + hash2(i, q) * 0.07, 8, 6), [0xc83a2e, 0xe0a030, 0x6a9a3a, 0xd8c8a0, 0x9a5a2a][(i + (q % 3)) % 5], new THREE.Matrix4().makeTranslation(x - 1.2 + (q % 6) * 0.48, 0.98, z - 0.25 + Math.floor(q / 6) * 0.45));
      const c = new Character(randomLook(() => hash2(i, 91 + this.vendors.length * 7), 40 + i * 6));
      c.anim = 'work';
      c.root.position.set(x, 0, z - 1.05);
      this.vendors.push(c);
      this.market.add(c.root);
    }
    const m = k.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    m.castShadow = m.receiveShadow = true;
    const t = textPlane('TERMELŐI PIAC', 4.2, 0.7, '#2f7a46', '#ffffff');
    t.position.set(4.4, 3.1, 0.6);
    this.market.add(m, t);
    this.market.position.set(10, g.surf.ground(14, -2), -2);
    this.market.visible = false;
  }
  private acts(x: number, z: number, add: Parameters<Game['act']['extra'][number]>[3]) {
    const g = this.g, L = g.life;
    if (g.player.mode !== 'foot') return;
    if (this.market.visible) for (let i = 0; i < 5; i++) if (Math.hypot(10 - 6 + i * 5.2 - x, -2 + (i % 2 ? 1.2 : 0) + 1.2 - z) < 1.9) add({ key: 'E', d: 0.2, label: 'Buy at the stall', run: () => g.panels.stall('Farmers’ market', ['alma', 'mez', 'kenyer', 'langos', 'palanta', 'viragcsokor', 'keramia', 'pogacsa']) });
    const c = this.culture();
    if (c && this.live('concert') && Math.hypot(c.x - x, c.z - z) < 3) add({ key: 'X', d: 0, label: 'Go to the concert', sub: g.fmt(2500), run: () => { if (!g.once('concert')) return g.hud.toast('You have already heard tonight’s programme.', 'info'); if (!L.spend(2500, 'Concert ticket')) return; g.audio?.piano?.(); g.routine('The lights go down. The first notes fill the hall…', 1.6, () => { L.feel(0, -0.03, 0.5); L.stat('events'); for (let i = 0; i < 3; i++) L.befriend(g.town.random().id, 5); g.hud.toast('A wonderful evening. You talked to three new people in the interval.', 'good', 6000); }); } });
    const h = this.events.find((e) => e.id === 'hike')!, a = h.at()!;
    if (this.live('hike') && !g.S.active.guided && Math.hypot(a.x - x, a.z - z) < 9) add({ key: 'E', d: 0.3, label: 'Join the guided hike', run: () => { if (g.once('hike')) g.missions!.accept(g.missions!.def('guided')!); else g.hud.toast('Today’s group has already left.', 'info'); L.stat('events'); } });
    const e = this.enc;
    if (!e || Math.hypot(e.x - x, e.z - z) > 3) return;
    if (e.kind === 'wallet') add({ key: 'E', d: -1, label: 'Pick up the wallet', run: () => this.wallet() });
    if (e.kind === 'car') add({ key: 'E', d: -1, label: 'Offer help', sub: 'breakdown', run: () => this.breakdown() });
  }
  /** clears the street, e.g. before a save is loaded */
  end() {
    const e = this.enc;
    if (!e) return;
    if (e.mesh) this.g.scene.remove(e.mesh);
    if (e.ch) { this.g.scene.remove(e.ch.root); e.ch.dispose(); }
    if (e.veh) this.g.vehicles.remove(e.veh);
    this.enc = null;
    this.t = 150 + Math.random() * 160;
  }
  private wallet() {
    const g = this.g, p = this.enc!.p!, amount = 14000;
    g.player.ch.play('pick', 0.8);
    this.end();
    g.startDialog({ name: 'A brown leather wallet', sub: 'on the pavement' }, { text: `There is ${g.fmt(amount)} inside and a library card: ${p.name}, ${p.home.street} ${p.home.number}.`, options: [
      { label: 'Bring it back', run: () => { g.missions!.accept(g.missions!.def('wallet')!, { to: p.id }); return null; } },
      { label: 'Keep the money', run: () => { g.life.earn(amount, 'Found money'); g.life.feel(0, 0, -0.35); g.life.befriend(p.id, -15); g.life.stat('dishonest'); g.hud.toast('It does not feel good. Somebody may have seen you.', 'warn', 6000); return null; } },
      { label: 'Put it on a wall where the owner may find it', run: () => { g.life.feel(0, 0, 0.03); return null; } }] });
  }
  private breakdown() {
    const g = this.g, e = this.enc!, p = e.p!, L = g.life, done = (n: number, text: string): Node_ => { L.earn(n, 'Roadside help'); L.befriend(p.id, 14); L.stat('helped'); g.later(3, () => this.end()); this.t = 200; if (e.veh) (e.veh.indicator = 0), (e.veh.lights = true); return { text, options: [{ label: 'Jó utat!', run: () => null }] }; };
    const o: Option[] = [
      { label: 'Use my toolbox', sub: L.count('szerszam') ? undefined : 'you have none', off: !L.count('szerszam'), run: () => { g.player.ch.play('pick', 1.2); return done(12000, 'It was only a loose cable? You are a magician!'); } },
      { label: 'Pour in my fuel can', sub: 'you have one', off: !L.count('kanna'), run: () => { L.take('kanna'); return done(14000, 'Petrol! It was the petrol. How embarrassing. Thank you!'); } },
      { label: 'Let me push', run: () => { L.feel(-0.03, -0.1, 0); return done(6000, 'It is rolling… it is coughing… it runs! Köszönöm!'); } },
      { label: 'I can recommend a garage', run: () => { const q = g.places.nearest(e.x, e.z, (k) => k.cat === 'garage'); L.befriend(p.id, 3); return { text: q ? `${q.name}? Good idea, I will call them.` : 'Oh well. Thanks.', options: [{ label: 'Good luck', run: () => null }] }; } },
      { label: 'Sorry, no time', run: () => null }];
    g.startDialog({ name: p.name, sub: p.job }, { text: 'It just stopped. In the middle of a sentence, more or less. Do you know anything about cars?', options: o }, undefined, p);
  }
  /** an extra line for the lost visitor */
  options(p: Person, menu: (t: string) => Node_): Option[] {
    const e = this.enc, g = this.g;
    if (e?.kind !== 'tourist' || e.p?.id !== p.id) return [];
    const l = LANDMARKS[e.lm!], w = g.worldPos(), a = Math.atan2(l.x - w.x, -(l.z - w.z)), dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], i = (Math.round(a / (Math.PI / 4)) + 8) % 8, opts = [i, (i + 3) % 8, (i + 5) % 8].sort(() => Math.random() - 0.5);
    return [{ label: 'You were calling me?', run: () => ({ text: `Yes! I am lost. I am looking for ${l.hu}. Which way is it from here?`, options: [...opts.map((q): Option => ({ label: `To the ${dirs[q]}, about ${(Math.hypot(l.x - w.x, l.z - w.z) / 1000).toFixed(1)} km`, run: () => { this.end(); if (q === i) { g.life.earn(3000, 'Helped a visitor'); g.life.befriend(p.id, 10); g.life.stat('helped'); return menu('Perfect, I can see it on the map now. Thank you!'); } return menu('Hm, my phone says something else… but thank you anyway.'); } })), { label: 'I am not sure myself', run: () => { this.end(); return menu('Ha! Then we are both exploring.'); } }] }) }];
  }

  private spawn() {
    const g = this.g, p = g.player.pos, f = g.player.heading, drive = g.driving.phase === 'driving';
    if (g.sky.night > 0.6 && Math.random() < 0.6) return;
    const kinds = drive ? ['car'] : ['wallet', 'car', 'tourist', 'tourist'], kind = pick(Math.random, kinds) as 'wallet' | 'car' | 'tourist';
    if (kind === 'tourist') {
      const a = g.crowd.list.find((q) => (q.mode === 'walk' || (q.mode === 'spot' && q.seat < 0)) && q.p.age > 18 && !g.S.rel[q.p.id] && q.pos.distanceTo(p) < 40);
      if (!a) return;
      a.mode = 'spot';
      (a as any).back = null;
      const far = LANDMARKS.map((l, i) => [i, Math.hypot(l.x - p.x, l.z - p.z)] as const).filter((q) => q[1] > 250 && q[1] < 2600);
      this.enc = { kind, x: a.pos.x, z: a.pos.z, t: 60, p: a.p, a, lm: pick(Math.random, far)[0] };
      g.crowd.say(a, 'Excuse me! Can you help me?', 6);
      return;
    }
    const who = g.town.list.filter((q) => q.age > 20 && Math.hypot(q.hx - p.x, q.hz - p.z) < 900 && !g.crowd.has(q.id));
    if (!who.length) return;
    const P = pick(Math.random, who), d = kind === 'wallet' ? 16 : drive ? 150 : 55, a = f + (Math.random() - 0.5) * 0.9, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
    const n = g.idx.nearestEdge(x, z, kind === 'wallet' ? (e) => e.cls > 11 : (e) => e.cls >= 6 && e.cls <= 10 && e.width >= 5, 60);
    if (!n) return;
    const i = n.i * 2, h = Math.atan2(n.e.pts[i + 2] - n.e.pts[i], n.e.pts[i + 3] - n.e.pts[i + 1]);
    if (kind === 'wallet') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.15), new THREE.MeshStandardMaterial({ color: 0x6a3f22, roughness: 0.6, emissive: 0x3a2008, emissiveIntensity: 0.6 }));
      m.position.set(n.x, g.surf.ground(n.x, n.z) + 0.03, n.z);
      m.rotation.y = Math.random() * 3;
      g.scene.add(m);
      this.enc = { kind, x: n.x, z: n.z, t: 120, mesh: m, p: P };
    } else {
      if (Math.hypot(n.x - p.x, n.z - p.z) < 30) return;
      const off = n.e.width / 2 - 0.6, vx = n.x - Math.cos(h) * off, vz = n.z + Math.sin(h) * off, v = g.spawnVehicle(pick(Math.random, ['hatch', 'sedan', 'retro']), vx, vz, h, 'mission'), ch = new Character(P.look), cx = vx - Math.cos(h) * 1.9, cz = vz + Math.sin(h) * 1.9;
      v.indicator = 1;
      ch.anim = 'phone';
      ch.root.position.set(cx, g.surf.ground(cx, cz), cz);
      ch.root.rotation.y = h - Math.PI / 2;
      g.scene.add(ch.root);
      this.enc = { kind, x: cx, z: cz, t: 150, veh: v, ch, p: P };
      g.hud.toast('Somebody has broken down nearby.', 'info');
    }
  }
  private update(dt: number) {
    const g = this.g, w = g.worldPos(), on = this.live('market');
    if (on !== this.market.visible) { this.market.visible = on; if (on && Math.hypot(w.x, w.z) < 900) g.hud.toast('The farmers’ market on Fő tér is open.', 'info'); }
    if (on && Math.hypot(w.x - 14, w.z) < 140) for (const v of this.vendors) v.update(dt);
    const e = this.enc;
    if (e) {
      e.t -= dt;
      if (e.ch) { e.ch.lookAt(g.player.pos.x, g.player.pos.z, e.ch.root.rotation.y, dt); e.ch.update(dt); }
      if (e.veh) { e.veh.indicator = Math.floor(e.t * 1.25) % 2 ? 1 : -1; }
      if (e.a) { e.x = e.a.pos.x; e.z = e.a.pos.z; if (!g.crowd.list.includes(e.a)) return this.end(); }
      if ((e.t <= 0 && !g.dialog.open) || Math.hypot(e.x - w.x, e.z - w.z) > 320) this.end();
    } else if (!g.indoor.inside && !g.jobs?.on && !g.races?.on && !g.play?.busy && !g.transit.riding && (this.t -= dt) <= 0) { this.t = 40; this.spawn(); }
  }
  private markers(): Marker[] {
    const out: Marker[] = this.events.filter((e) => this.live(e.id) && e.id !== 'race').map((e) => ({ ...e.at(), kind: 'event', icon: e.icon, label: e.title }) as Marker).filter((m) => m.x !== undefined);
    if (this.enc && this.enc.kind !== 'wallet') out.push({ x: this.enc.x, z: this.enc.z, kind: 'event', icon: '❔', label: 'Somebody needs help' });
    return out;
  }
}
