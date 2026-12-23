import * as THREE from 'three';
import { hash2, pick } from '../core/math';
import { Animal } from '../entities/animals';
import type { Actor } from '../npc/crowd';
import type { Person } from '../npc/people';
import type { Node_, Option } from '../ui/dialog';
import type { Marker } from '../ui/mapview';
import { LANDMARKS } from '../world/landmarks';
import type { PlaceCat } from '../world/places';
import type { Game } from './game';
import { ITEMS } from './items';
import type { Track } from './jobs';
import type { MissionState } from './state';

type P2 = { x: number; z: number };
interface Stage {
  /** journal and tracker line */ text: string | ((m: MissionState) => string);
  type: 'talk' | 'act' | 'go' | 'event';
  at?: (m: MissionState) => P2 | null;
  who?: (m: MissionState) => Person | null;
  /** what the player says / what the prompt says */ say?: string; reply?: string | ((m: MissionState) => string);
  r?: number; needs?: Record<string, number>; hours?: number; busy?: string;
  ev?: string; test?: (p: any, m: MissionState) => boolean; count?: number;
  can?: (m: MissionState) => string | null;
  done?: (m: MissionState) => void;
}
export interface Mission { id: string; title: string; main?: boolean; giver: () => Person | null; after?: string; ask: string; offer: string; stages: Stage[]; money: number; rel: number; item?: string; end: string; start?: (m: MissionState) => void; hidden?: boolean; tease: string }

/** Optional stories. Residents offer them in conversation; nothing in the game depends on finishing them. */
export class Missions {
  defs: Mission[] = [];
  private dog: Animal | null = null;
  private dogFollows = false;
  constructor(private g: Game) {
    this.write();
    g.act.extra.push((x, z, _y, add) => {
      for (const [d, m] of this.active()) {
        const s = d.stages[m.stage], p = s.type === 'act' && g.player.mode === 'foot' ? s.at?.(m) : null;
        if (!p || Math.hypot(p.x - x, p.z - z) > (s.r ?? 3)) continue;
        const no = s.can?.(m) ?? this.missing(s);
        add({ key: 'E', d: -2, label: s.say ?? 'Look around', sub: no ?? d.title, run: () => { if (no) return g.hud.toast(no, 'warn'); const go = () => this.next(d, m); if (s.busy) g.routine(s.busy, s.hours ?? 0.4, go); else go(); } });
      }
    });
    for (const e of ['photo', 'fish', 'race', 'penalties', 'hoops', 'job:done', 'busoff', 'stamp', 'exhibit', 'enter', 'swim', 'bee', 'vehicle', 'property', 'eat', 'found', 'talk', 'buy', 'sit']) g.events.on(e, (p) => this.event(e, p));
    g.updaters.push((dt) => this.update(dt));
    g.markers.push(() => this.markers());
  }
  def(id: string) { return this.defs.find((d) => d.id === id); }
  active(): [Mission, MissionState][] { return Object.entries(this.g.S.active).map(([id, m]) => [this.def(id), m] as [Mission, MissionState]).filter((q) => q[0] && q[1].stage < q[0].stages.length); }
  offered(): Mission[] { const S = this.g.S; return this.defs.filter((d) => !d.hidden && !S.done.includes(d.id) && !S.active[d.id] && (!d.after || S.done.includes(d.after))); }
  /** true when a story needs this resident to be reachable */
  wants(id: string) { return this.active().some(([d, m]) => d.stages[m.stage].who?.(m)?.id === id) || this.offered().some((d) => d.giver()?.id === id); }

  // ---------------------------------------------------------------- helpers for writing missions
  private person(f: (p: Person) => boolean, seed = 0): () => Person | null { let c: Person | null | undefined; return () => (c === undefined ? (c = this.g.town.list.filter(f).sort((a, b) => hash2(a.n, seed) - hash2(b.n, seed))[0] ?? null) : c); }
  private clerk(c: PlaceCat, name?: RegExp): () => Person | null { let q: Person | null | undefined; return () => { if (q === undefined) { const p = this.g.places.list.filter((p) => p.cat === c && (!name || name.test(p.name)) && this.g.town.staff.get(p.id)?.length).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]; q = p ? this.g.town.staff.get(p.id)![0] : null; } return q; }; }
  private lm(id: string, dx = 0, dz = 0): () => P2 { return () => { const l = LANDMARKS.find((q) => q.id === id)!, p = { x: l.x + dx, z: l.z + dz }, y = this.g.map.height(p.x, p.z); this.g.surf.resolve(p, 0.8, y + 0.2, y + 1.5); return p; }; }
  private place(c: PlaceCat, name?: RegExp): () => P2 | null { return () => { const p = this.g.places.list.filter((p) => p.cat === c && (!name || name.test(p.name))).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]; return p ?? null; }; }
  private home(p: Person): P2 { return { x: p.home.doorX + Math.sin(p.home.doorA) * 0.9, z: p.home.doorZ + Math.cos(p.home.doorA) * 0.9 }; }
  /** where a resident can be met right now */
  spot(p: Person): P2 {
    const g = this.g, a = g.crowd.has(p.id);
    if (a) return { x: a.pos.x, z: a.pos.z };
    const s = g.town.at(p, g.S.day, g.S.hour);
    if (s.kind === 'home' || s.kind === 'away') return this.home(p);
    return s.place ? { x: s.place.x, z: s.place.z } : { x: s.x, z: s.z };
  }
  private missing(s: Stage): string | null { for (const [i, n] of Object.entries(s.needs ?? {})) if (this.g.life.count(i) < n) return `Needs ${n} × ${ITEMS[i].name}`; return null; }

  // ---------------------------------------------------------------- flow
  accept(d: Mission, data?: any) {
    const g = this.g, m: MissionState = { stage: 0, n: 0, data };
    g.S.active[d.id] = m;
    g.S.tracked = d.id;
    d.start?.(m);
    g.hud.banner(d.title, this.line(d, m), d.main ? 'p' : 's', 4200);
    g.audio?.ui('mission');
    this.route(d, m);
  }
  line(d: Mission, m: MissionState) { const s = d.stages[m.stage]; return typeof s.text === 'string' ? s.text : s.text(m); }
  target(d: Mission, m: MissionState): P2 | null { const s = d.stages[m.stage]; if (!s) return null; const w = s.who?.(m); return w ? this.spot(w) : s.at?.(m) ?? null; }
  route(d: Mission, m: MissionState) { const t = this.target(d, m); if (t && !this.g.jobs?.on) this.g.nav.set(t.x, t.z, d.title, true); }
  private next(d: Mission, m: MissionState) {
    const g = this.g, s = d.stages[m.stage];
    for (const [i, n] of Object.entries(s.needs ?? {})) g.life.take(i, n);
    s.done?.(m);
    m.stage++;
    m.n = 0;
    if (m.stage >= d.stages.length) return this.finish(d);
    g.audio?.ui('good');
    g.hud.toast(this.line(d, m), 'info', 6500);
    if (g.S.tracked === d.id) this.route(d, m);
  }
  private finish(d: Mission) {
    const g = this.g, w = d.giver();
    delete g.S.active[d.id];
    if (!d.hidden || d.id === 'start') g.S.done.push(d.id);
    if (g.S.tracked === d.id) (g.S.tracked = Object.keys(g.S.active)[0] ?? ''), g.nav.target?.auto && g.nav.clear();
    if (d.item) g.life.give(d.item);
    if (d.money) g.life.earn(d.money, d.title, true);
    if (w && d.rel) g.life.befriend(w.id, d.rel);
    g.life.stat(d.hidden ? 'favours' : 'missions');
    g.hud.banner(d.title, `${d.end}${d.money ? `  +${g.fmt(d.money)}` : ''}`, 'z', 6500);
    g.audio?.ui('fanfare');
    g.events.emit('mission:done', d.id);
  }
  drop(id: string) { delete this.g.S.active[id]; if (this.g.S.tracked === id) (this.g.S.tracked = Object.keys(this.g.S.active)[0] ?? ''), this.g.nav.target?.auto && this.g.nav.clear(); }
  private event(e: string, p: any) {
    for (const [d, m] of this.active()) {
      const s = d.stages[m.stage];
      if (s.type !== 'event' || s.ev !== e || (s.test && !s.test(p, m))) continue;
      m.n = (m.n ?? 0) + 1;
      if (m.n >= (s.count ?? 1)) this.next(d, m);
      else this.g.hud.toast(`${d.title}: ${m.n} of ${s.count}`, 'good');
    }
  }
  /** Lines that show up in a conversation with this resident. */
  options(p: Person, menu: (t: string) => Node_): Option[] {
    const out: Option[] = [], g = this.g;
    for (const [d, m] of this.active()) {
      const s = d.stages[m.stage];
      if (s.type !== 'talk' || s.who?.(m)?.id !== p.id) continue;
      const no = s.can?.(m) ?? this.missing(s);
      out.push({ label: s.say ?? d.title, sub: no ?? undefined, run: () => { if (no) return menu(pick(Math.random, ['Not yet? No hurry.', 'Come back when you have it.'])); const r = typeof s.reply === 'function' ? s.reply(m) : s.reply ?? 'Thank you.'; this.next(d, m); return { text: r, options: [{ label: 'Glad to help', run: () => null }, { label: 'One more thing…', run: () => menu('Yes?') }] }; } });
    }
    for (const d of this.offered()) if (d.giver()?.id === p.id) out.push({ label: d.ask, run: () => ({ text: d.offer, options: [{ label: 'I will do it', run: () => { this.accept(d); return { text: pick(Math.random, ['You are a treasure.', 'Köszönöm! That means a lot.', 'Wonderful. Good luck!']), options: [{ label: 'See you', run: () => null }] }; } }, { label: 'Not right now', run: () => menu('Of course. It can wait.') }] }) });
    if (g.S.rel[p.id]?.v >= 12 && !out.length && !g.S.active.favour) out.push({ label: 'Can I do something for you?', off: g.S.stats[`fav:${p.id}`] === g.S.day, run: () => this.favour(p, menu) });
    return out;
  }
  /** small repeatable requests of acquaintances */
  private favour(p: Person, menu: (t: string) => Node_): Node_ {
    const g = this.g, T = g.town.list, k = Math.floor(Math.random() * 3), other = pick(Math.random, T.filter((q) => q !== p && Math.hypot(q.hx - p.hx, q.hz - p.hz) > 200 && Math.hypot(q.hx - p.hx, q.hz - p.hz) < 1300));
    const item = pick(Math.random, ['kenyer', 'viragcsokor', 'mez', 'konyv', 'palanta', 'csiga', 'bonbon']), n = item === 'csiga' ? 3 : 1;
    const text = k === 0 ? `Could you take this parcel to ${other.name}, ${other.home.street} ${other.home.number}?` : k === 1 ? `I would love ${n > 1 ? `${n} × ` : 'a '}${ITEMS[item].name.toLowerCase()}, but I cannot leave now. I will pay you back, of course.` : `Would you tell ${other.name} that the choir practice moved to Thursday? ${other.first} never picks up the phone.`;
    return { text, options: [{ label: 'Sure', run: () => { g.S.stats[`fav:${p.id}`] = g.S.day; if (k === 0) g.life.give('csomag', 1, true); this.accept(this.def('favour')!, { k, from: p.id, to: other.id, item, n }); return { text: 'Köszönöm! You are very kind.', options: [{ label: 'No problem', run: () => null }] }; } }, { label: 'Sorry, not today', run: () => menu('No problem at all.') }] };
  }
  track(): Track | null {
    const id = this.g.S.tracked, d = this.def(id), m = this.g.S.active[id];
    if (!d || !m || m.stage >= d.stages.length) return null;
    const t = this.target(d, m), w = this.g.worldPos(), s = d.stages[m.stage];
    return { title: d.title, text: this.line(d, m) + ((s.count ?? 1) > 1 ? ` (${m.n ?? 0} of ${s.count})` : ''), dist: t ? Math.hypot(t.x - w.x, t.z - w.z) : undefined, color: d.main ? 'p' : 's' };
  }
  markers(): Marker[] {
    const out: Marker[] = [];
    for (const [d, m] of this.active()) { const t = this.target(d, m); if (t) out.push({ ...t, kind: 'mission', label: d.title }); }
    for (const d of this.offered()) { const w = d.giver(); if (w) out.push({ ...this.spot(w), kind: 'mission', icon: d.main ? '📖' : '❗', near: true, label: `${d.title}: ${w.name}` }); }
    return out;
  }
  private rt = 0;
  private update(dt: number) {
    const g = this.g, w = g.worldPos();
    for (const [d, m] of this.active()) {
      const s = d.stages[m.stage];
      if (s.type === 'go') { const t = s.at?.(m); if (t && Math.hypot(t.x - w.x, t.z - w.z) < (s.r ?? 8)) this.next(d, m); }
    }
    // moving targets: refresh the route now and then
    if ((this.rt -= dt) <= 0) { this.rt = 8; const d = this.def(g.S.tracked), m = g.S.active[g.S.tracked]; if (d && m && g.nav.target?.auto && !g.jobs?.on && d.stages[m.stage]?.who) { const t = this.target(d, m); if (t && Math.hypot(t.x - g.nav.target.x, t.z - g.nav.target.z) > 12) this.route(d, m); } }
    this.dogs(dt);
  }
  private dogs(dt: number) {
    const g = this.g, m = g.S.active.dog, want = !!m && (m.stage === 0 || m.stage === 1);
    if (!want) { if (this.dog) (g.scene.remove(this.dog.mesh), this.dog.dispose(), (this.dog = null)); return; }
    if (!this.dog) { this.dog = new Animal('dog', 2); const p = this.def('dog')!.stages[0].at!(m)!; this.dog.pos.set(p.x, g.map.height(p.x, p.z), p.z); g.scene.add(this.dog.mesh); this.dogFollows = false; }
    if (m.stage === 1) this.dogFollows = true;
    const a = this.dog, p = g.player.pos, dx = p.x - a.pos.x, dz = p.z - a.pos.z, l = Math.hypot(dx, dz);
    if (this.dogFollows && l > 40) a.pos.set(p.x - 2, p.y, p.z - 2);
    const v = this.dogFollows && l > 1.8 ? Math.min(7, l * 1.1) : 0;
    if (v) { a.heading = Math.atan2(dx, dz); a.pos.x += (dx / l) * v * dt; a.pos.z += (dz / l) * v * dt; }
    a.v = v;
    a.pos.y = g.surf.ground(a.pos.x, a.pos.z, a.pos.y + 0.6);
    a.sync(dt);
  }

  // ---------------------------------------------------------------- the stories
  private write() {
    const g = this.g, T = g.town, libr = this.clerk('library'), old = this.person((p) => p.age > 72 && p.persona === 'nostalgic', 3), D = (m: Mission) => this.defs.push(m);
    const J = /Juh[aá]sz|M[uű]vel/i, seen = (m: MissionState) => (m.data ??= { seen: [] }).seen as string[];
    D({
      id: 'main', title: 'The Fourth Key', main: true, giver: libr, money: 400000, rel: 40, item: 'konyv', tease: 'The librarian found a letter from 1884 that nobody can explain.',
      ask: 'You look puzzled. What is that letter?', offer: 'It fell out of a donated prayer book. A young bridge worker called Ferkó wrote it in 1884, when the viaduct was new. He says the builders hid a box “for those who come after the trains”, and that the first sign lies at the foot of the bridge. Would you look for it?',
      start: () => g.life.give('level', 1, true), end: 'Your find is on display and the whole town knows your name. Shops now give you a discount.',
      stages: [
        { type: 'act', text: 'Search the foot of the viaduct for the first sign.', at: this.lm('viaduct', 4, 14), r: 6, say: 'Search between the stones', busy: 'Searching…', hours: 0.4, done: () => { g.life.give('kulcs'); g.hud.toast('A rusty key behind a loose stone. Stamped with the number 4.', 'good', 7000); } },
        { type: 'talk', text: 'Find someone who remembers the old stories of the bridge builders.', who: old, say: 'Do you know what this key opens?', reply: 'Number four… My great-grandfather was a mason on that bridge. He always said there were four foremen and four keys, but only one of them was ever used. The drawings of the works hang in the Juhász Ferenc culture house. Look at the bridge builders.' },
        { type: 'event', text: 'Study the exhibition in the Juhász Ferenc culture house.', at: this.place('culture', J), ev: 'exhibit', done: () => { g.life.give('terkep'); g.hud.toast('Behind the frame: a survey sketch with three cliffs and three lines that cross.', 'good', 7500); } },
        ...(['nyakasko', 'madarszirt', 'kaptarkovek'] as const).map((id, i): Stage => ({ type: 'act', text: `Compare the sketch with the view from ${LANDMARKS.find((l) => l.id === id)!.hu}. (${i + 1} of 3)`, at: this.lm(id), r: 14, say: 'Hold the sketch against the horizon', done: (m) => { seen(m).push(id); g.hud.toast(['One line runs east, towards the forest.', 'The second line crosses the first beyond Iharos.', 'All three lines meet on Közép Hill.'][i], 'good', 6000); } })),
        { type: 'act', text: 'Dig where the three lines meet: the viewpoint on Közép Hill.', at: this.lm('kozephegy', 2, 2), r: 7, say: 'Dig here', busy: 'Digging…', hours: 0.8, done: () => { g.life.give('doboz'); g.life.take('terkep'); } },
        { type: 'talk', text: 'Open the box together with the grandchild of the bridge builders.', who: old, needs: { kulcs: 1 }, say: 'I found it. Shall we open the box?', reply: 'The key turns as if it had been oiled yesterday. A photograph of forty dusty faces, four silver coins and a note: “We built it so that people can meet.” My great-grandfather is in the second row… Take it to the library. It belongs to everyone.' },
        { type: 'talk', text: 'Take the time capsule to the library.', who: libr, needs: { doboz: 1 }, say: 'This belongs in your collection', reply: 'I have goosebumps. We will open an exhibition tonight, and you must be there. Come to the culture house after five!' },
        { type: 'event', text: 'Attend the opening at the culture house (17:00 – 22:00).', at: this.place('culture', J), ev: 'enter', test: (p) => p?.cat === 'culture' && g.S.hour >= 17, done: () => { for (const q of T.list.slice(0, 60)) if (g.S.rel[q.id]) g.life.befriend(q.id, 4); g.life.feel(0, 0.1, 0.4); } },
      ],
    });
    D({ id: 'start', title: 'Settling In', hidden: true, giver: () => null, ask: '', offer: '', tease: '', money: 15000, rel: 0, end: 'You know your way around now. The rest is up to you.', stages: [
      { type: 'event', text: 'Say hello to somebody. Walk up to a resident and press E.', ev: 'talk' },
      { type: 'event', text: 'Buy something to eat in a bakery or shop.', at: this.place('bakery'), ev: 'buy' },
      { type: 'go', text: 'Have a look at the viaduct. White and green BiaShare vehicles can be used by everyone.', at: this.lm('viaduct', 4, 22), r: 45 },
      { type: 'event', text: 'Earn your first money. Restaurants, shops, the post office and the town hall have work, see your journal (J).', ev: 'job:done' }] });
    const owner = this.person((p) => !!p.dog && p.age > 30, 1);
    D({ id: 'dog', title: 'Bodri Is Missing', giver: owner, money: 12000, rel: 25, tease: 'A dog slipped its collar near the creek.', ask: 'You look worried. What happened?', offer: 'Bodri ran off by the Füzes creek when a scooter backfired. Brown, friendly, terrible listener. Could you look for him in the creek park?', end: 'Bodri is home and already asleep.', stages: [
      { type: 'act', text: 'Look for the brown dog in the Füzes creek park.', at: this.lm('fuzes', 18, 22), r: 5, say: 'Call Bodri', done: () => { g.audio?.ui('bark'); } },
      { type: 'talk', text: () => `Bring Bodri back to ${owner()?.name}.`, who: owner, say: 'Look who I found!', reply: 'Bodri! You silly, silly dog. How can I ever thank you?' }] });
    const ilona = this.person((p) => p.age > 74 && p.female && p.persona !== 'grumpy', 5);
    D({ id: 'basket', title: 'A Full Basket', giver: ilona, money: 9000, rel: 25, tease: 'An elderly resident cannot carry her shopping any more.', ask: 'Can I bring you something from the shop?', offer: 'My knees say no to the hill today. A loaf of bread, three apples and a jar of honey would save my week. I will pay you, naturally.', end: 'Warm pogácsa for the road.', item: 'pogacsa', stages: [{ type: 'talk', text: () => `Bring bread, three apples and honey to ${ilona()?.name}.`, who: ilona, needs: { kenyer: 1, alma: 3, mez: 1 }, say: 'Your groceries have arrived', reply: 'Everything fresh! Sit, sit, take a pogácsa. No, take two.' }] });
    const post = this.clerk('gifts');
    D({ id: 'photos', title: 'Greetings from Biatorbágy', giver: post, money: 45000, rel: 20, tease: 'The gift shop needs new postcards.', ask: 'Your postcards look a little old', offer: 'Because they are from 1987! I need four good photographs of four different sights. Fifty-five points or better, otherwise the printer complains. Press C to use your camera.', end: 'Your pictures now travel the world for 250 Ft each.', stages: [
      { type: 'event', text: 'Photograph four different sights with at least 55 points.', ev: 'photo', count: 4, test: (p, m) => { const s = seen(m); if (!p.id.startsWith('place:') || p.score < 55 || s.includes(p.id)) return false; s.push(p.id); return true; } },
      { type: 'talk', text: () => `Show the pictures to ${post()?.name}.`, who: post, say: 'Four postcards, as ordered', reply: 'Look at that light! People will think we live in a painting.' }] });
    const angler = this.person((p) => p.hobby === 'fishing' && p.age > 35, 2);
    D({ id: 'carp', title: 'The Big One', giver: angler, money: 20000, rel: 22, tease: 'An angler does not believe in big fish.', ask: 'Any luck with the fish?', offer: 'Nobody has pulled anything over four kilos out of here since my father. Bring me proof and I will eat my hat. You need a rod from a hardware store; there are piers on every lake.', end: 'A hat was eaten. Partly.', item: 'csali', stages: [
      { type: 'event', text: 'Catch a fish of at least 4 kg from one of the piers.', at: () => { const w = g.worldPos(); return [...g.props.piers].sort((a, b) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(b.x - w.x, b.z - w.z))[0] ?? null; }, ev: 'fish', test: (p) => p.w >= 4 },
      { type: 'talk', text: () => `Tell ${angler()?.name} about your catch.`, who: angler, say: 'It was over four kilos', reply: 'Four kilos! And you have witnesses? …Fine. Pass me the hat.' }] });
    const mech = this.clerk('garage');
    D({ id: 'retro', title: 'Barn Find', giver: mech, money: 0, rel: 20, tease: 'An old Szarvas 601 is rusting away in the forest.', ask: 'Do you know any old cars for sale?', offer: 'For sale, no. Forgotten, yes! There is a Szarvas 601 in the bunkers of the old missile base in the Iharos forest. If you get it running, it is yours. Take a toolbox and a can of fuel.', end: 'A Szarvas 601 of your own. It smokes, but it is yours.', stages: [
      { type: 'go', text: 'Find the abandoned missile base in the forest.', at: this.lm('missile'), r: 60 },
      { type: 'act', text: 'Repair the Szarvas with a toolbox and a fuel can.', at: this.lm('missile', 6, 4), r: 6, needs: { szerszam: 1, kanna: 1 }, say: 'Bring the old Szarvas back to life', busy: 'Cleaning plugs, pouring fuel, hoping…', hours: 1.2, done: () => { const p = g.player.pos, v = g.garage!.give('retro', 0x9fb4c4, p.x, p.z, { cond: 0.55, dirt: 1, fuel: 9 }); v.place(p.x + 3, p.z + 1, 0.6, g.surf); } },
      { type: 'talk', text: () => `Show the Szarvas to ${mech()?.name}.`, who: mech, say: 'It runs!', reply: 'I heard you from two streets away. That sound! Never let anyone fix it completely.' }] });
    const rider = this.person((p) => p.hobby === 'cycling' && p.age < 45, 4);
    D({ id: 'rider', title: 'Faster Than Yesterday', giver: rider, money: 18000, rel: 20, tease: 'A cyclist claims to hold the record on the viaduct route.', ask: 'Fast bike. Are you any good?', offer: 'Good? I own the Viaduct Ride! Win it once and I will buy you ice cream for a week. The start flag is by Fő tér.', end: 'One scoop, any flavour.', item: 'fagyi', stages: [
      { type: 'event', text: 'Win the Viaduct Ride. You need a bicycle.', at: () => g.races?.starts.find((s) => s.def.id === 'viaduct') ?? null, ev: 'race', test: (p) => p.id === 'viaduct' && p.place === 1 },
      { type: 'talk', text: () => `Collect your ice cream from ${rider()?.name}.`, who: rider, say: 'I won the Viaduct Ride', reply: 'I saw it. My legs hurt from watching. Respect!' }] });
    const mover = this.person((p) => p.role !== 'pupil' && p.age > 25 && p.age < 60 && p.persona !== 'grumpy', 6), to = () => { const m = mover(); return m ? g.town.list.filter((q) => Math.hypot(q.hx - m.hx, q.hz - m.hz) > 700).sort((a, b) => hash2(a.n, 9) - hash2(b.n, 9))[0] : null; }, van = () => (['van', 'pickup'].includes(g.vehicles.list.filter((v) => v.pos.distanceTo(g.player.pos) < 22).find((v) => v.spec.kind === 'van' || v.spec.kind === 'pickup')?.spec.kind ?? '') ? null : 'Park a van or pickup next to the house');
    D({ id: 'moving', title: 'Moving Day', giver: mover, money: 26000, rel: 22, tease: 'Somebody has twenty boxes and no van.', ask: 'Are you moving house?', offer: 'Only my piano notes, my sister’s kitchen and nineteen other boxes. Do you have a van or a pickup? A BiaShare van stands near the forest road, too.', end: 'Nothing broke. Officially.', stages: [
      { type: 'act', text: () => `Bring a van or pickup to ${mover()?.home.street} ${mover()?.home.number} and load the boxes.`, at: () => (mover() ? this.home(mover()!) : null), r: 5, can: van, say: 'Load the boxes', busy: 'Loading…', hours: 0.6 },
      { type: 'act', text: () => `Drive to ${to()?.home.street} ${to()?.home.number} and unload.`, at: () => (to() ? this.home(to()!) : null), r: 5, can: van, say: 'Unload the boxes', busy: 'Unloading…', hours: 0.6 }] });
    const teach = this.clerk('school');
    D({ id: 'birds', title: 'Wild Neighbours', giver: teach, money: 24000, rel: 20, tease: 'A teacher needs pictures for a biology lesson.', ask: 'What are you teaching this week?', offer: 'Animals that live next door! The children know lions but not swans. Could you photograph two different wild animals? Deer in the fields, swans or ducks on the lakes, storks in the meadows. Be quiet, they are shy.', end: 'The class has named the deer “Pista”.', stages: [
      { type: 'event', text: 'Photograph two different wild animals: deer, swan, duck or stork.', ev: 'photo', count: 2, test: (p, m) => { const s = seen(m); if (!/deer|swan|duck|stork/.test(p.id) || s.includes(p.id)) return false; s.push(p.id); return true; } },
      { type: 'talk', text: () => `Bring the pictures to ${teach()?.name}.`, who: teach, say: 'Meet your neighbours', reply: 'Oh, these are lovely. The children will want to know their names.' }] });
    const coach = this.person((p) => p.hobby === 'football' && p.age > 28, 7);
    D({ id: 'match', title: 'Player Wanted', giver: coach, money: 15000, rel: 20, tease: 'The local team is one player short.', ask: 'Do you play football?', offer: 'Every Thursday! But our striker is on honeymoon. Score four out of five penalties at any of the pitches and you are in the squad.', end: 'Shirt number nine is yours.', item: 'foci', stages: [
      { type: 'event', text: 'Score at least four of five penalties at a football pitch.', at: () => { const w = g.worldPos(), p = g.props.pitches.filter((q) => q.goals.length && q.sport !== 'basketball').sort((a, b) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(b.x - w.x, b.z - w.z))[0]; return p ? { x: p.goals[0].x + Math.sin(p.goals[0].a) * 10, z: p.goals[0].z + Math.cos(p.goals[0].a) * 10 } : null; }, ev: 'penalties', test: (n) => n >= 4 },
      { type: 'talk', text: () => `Report to ${coach()?.name}.`, who: coach, say: 'Four in the net', reply: 'With that foot? Welcome to the team!' }] });
    const hall = this.clerk('townhall');
    D({ id: 'clean', title: 'A Clean Creek', giver: hall, money: 16000, rel: 18, tease: 'The town hall is looking for helping hands.', ask: 'Can I do something for the town?', offer: 'The parks need love after the weekend. Do one round as park keeper, and I will put in a good word everywhere. You can start the shift right here.', end: 'The herons approve.', stages: [{ type: 'event', text: 'Finish a park keeper shift. It starts at the town hall counter.', at: this.place('townhall'), ev: 'job:done', test: (p) => p.id === 'park' }, { type: 'talk', text: () => `Report to ${hall()?.name} at the town hall.`, who: hall, say: 'The parks are clean', reply: 'I saw it from the window. The mayor waved. Did you see the mayor wave?' }] });
    const hiker = this.person((p) => p.hobby === 'hiking' && p.age > 40, 8);
    D({ id: 'hike', title: 'Boots on the Blue Trail', giver: hiker, money: 20000, rel: 22, tease: 'A hiker collects stamps from every viewpoint.', ask: 'Where do you like to walk?', offer: 'Everywhere the blue mark leads! Here, take a trail booklet. Collect stamps at five viewpoints and we can finally talk seriously about socks.', end: 'You are now allowed an opinion on socks.', stages: [{ type: 'event', text: 'Stamp your trail booklet at five different viewpoints.', ev: 'stamp', count: 5 }, { type: 'talk', text: () => `Show ${hiker()?.name} your booklet.`, who: hiker, say: 'Five stamps', reply: 'Merino. Always merino. Now you know everything I know.' }] });
    const gran = this.person((p) => p.role === 'pensioner' && !p.female && p.persona !== 'shy', 11);
    D({ id: 'bus', title: 'The Old Route', giver: gran, money: 11000, rel: 20, tease: 'A retired bus driver misses his route.', ask: 'What did you do before you retired?', offer: 'Thirty-one years at the wheel of the town bus! Do me a favour: ride it three times and tell me if the drivers still brake before the church.', end: 'They still brake before the church.', stages: [{ type: 'event', text: 'Take three bus rides through the town.', ev: 'busoff', count: 3 }, { type: 'talk', text: () => `Tell ${gran()?.name} about the ride.`, who: gran, say: 'They still brake before the church', reply: 'Ha! I taught them that. Köszönöm, you made an old driver happy.' }] });
    const by = (id: string) => T.byId.get(id) ?? null;
    D({ id: 'favour', title: 'A Small Favour', hidden: true, giver: () => null, ask: '', offer: '', tease: '', money: 0, rel: 0, end: 'Small things make good neighbours.', stages: [
      { type: 'talk', text: (m) => { const q = m.data, o = by(q.to), f = by(q.from); return q.k === 0 ? `Take the parcel to ${o?.name}.` : q.k === 1 ? `Bring ${q.n > 1 ? `${q.n} × ` : ''}${ITEMS[q.item].name.toLowerCase()} to ${f?.name}.` : `Tell ${o?.name} about the choir practice.`; }, who: (m) => by(m.data.k === 1 ? m.data.from : m.data.to), say: 'I have something for you',
        can: (m) => (m.data.k === 1 && g.life.count(m.data.item) < m.data.n ? `Needs ${m.data.n} × ${ITEMS[m.data.item].name}` : null), reply: (m) => (m.data.k === 2 ? 'Thursday? Oh dear, I would have gone tomorrow. Thank you!' : 'How kind of you. Here, for your trouble.'),
        done: (m) => { const q = m.data; if (q.k === 0) g.life.take('csomag'); if (q.k === 1) g.life.take(q.item, q.n); g.life.earn(q.k === 1 ? ITEMS[q.item].price * q.n + 2500 : 4000, 'Favour'); g.life.befriend(q.from, 9); if (q.k !== 1) g.life.befriend(q.to, 5); } }] });
    D({ id: 'wallet', title: 'Lost Wallet', hidden: true, giver: () => null, ask: '', offer: '', tease: '', money: 0, rel: 0, end: 'Honesty travels fast in a small town.', stages: [{ type: 'talk', text: (m) => `Return the wallet to ${by(m.data.to)?.name}, ${by(m.data.to)?.home.street} ${by(m.data.to)?.home.number}.`, who: (m) => by(m.data.to), say: 'I found your wallet', reply: 'My wallet! With everything still in it! Please, take this.', done: (m) => { g.life.earn(7000, 'Finder’s reward'); g.life.befriend(m.data.to, 20); g.life.stat('honest'); } }] });
    D({ id: 'guided', title: 'Guided Hike', hidden: true, giver: () => null, ask: '', offer: '', tease: '', money: 12000, rel: 0, end: 'Fresh air, good company, muddy boots.', stages: [{ type: 'go', text: 'Walk with the group to the Százlépcső viewpoint.', at: this.lm('szazlepcso'), r: 18 }, { type: 'go', text: 'On to Madárszirt.', at: this.lm('madarszirt'), r: 18 }, { type: 'go', text: 'Finish at Nyakas-kő.', at: this.lm('nyakasko'), r: 18, done: () => g.life.feel(-0.05, -0.05, 0.2) }] });
  }
}
export type { Actor, THREE };
