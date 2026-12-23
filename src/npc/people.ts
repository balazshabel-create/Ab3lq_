import { hash2, pick, type Rng, rng } from '../core/math';
import { type Look, randomLook } from '../entities/character';
import type { WorldIndex } from '../world/index';
import { LANDMARKS } from '../world/landmarks';
import type { Building, MapData } from '../world/mapdata';
import { CAT_INFO, type Place, type PlaceCat, type Places } from '../world/places';
import type { Props } from '../world/props';

export type Role = 'staff' | 'commuter' | 'pensioner' | 'pupil' | 'home' | 'special';
export type Persona = 'cheerful' | 'grumpy' | 'shy' | 'chatty' | 'sporty' | 'nostalgic' | 'dreamy';
export type Hobby = 'fishing' | 'dog' | 'jogging' | 'football' | 'gardening' | 'photography' | 'hiking' | 'reading' | 'cycling' | 'cooking';
export type ActKind = 'home' | 'work' | 'away' | 'sit' | 'chat' | 'fish' | 'play' | 'exercise' | 'garden' | 'bus' | 'shop' | 'terrace' | 'view' | 'patrol';

export interface Slot { from: number; kind: ActKind; x: number; z: number; h: number; place?: Place; seat?: number; label: string }
export interface Person {
  id: string; n: number; name: string; first: string; family: string; age: number; female: boolean; look: Look; role: Role; persona: Persona; hobby: Hobby;
  home: Building; hx: number; hz: number; work?: Place; shift: [number, number]; job: string; dog: boolean; mission?: string;
}

const FAMILY = 'Kovács,Tóth,Nagy,Szabó,Horváth,Varga,Kiss,Molnár,Németh,Farkas,Balogh,Papp,Takács,Juhász,Lakatos,Mészáros,Oláh,Simon,Rácz,Fekete,Szilágyi,Török,Fehér,Gál,Kis,Szűcs,Kocsis,Pintér,Fodor,Orsós,Szalai,Sipos,Magyar,Lukács,Gulyás,Biró,Király,Katona,László,Jakab,Bogdán,Balog,Boros,Sándor,Fazekas,Kelemen,Antal,Somogyi,Váradi,Fülöp,Orosz,Vincze,Veres,Hegedűs,Deák,Budai,Pap,Bálint,Pál,Illés,Szekeres,Nemes,Major,Vörös,Bodnár,Lengyel,Kerekes,Hajdu,Barta,Máté,Hegyi,Wágner,Schmidt,Müller,Bakos,Halász,Dudás'.split(',');
const MEN = 'Bence,Máté,Levente,Dávid,Ádám,Gábor,Zoltán,László,István,József,János,Ferenc,Attila,Péter,Tamás,Zsolt,Tibor,András,Csaba,Imre,Lajos,György,Balázs,Gergő,Márton,Dániel,Kristóf,Norbert,Róbert,Sándor,Béla,Kálmán,Botond,Áron,Olivér,Marcell,Vilmos,Ernő,Géza,Barnabás'.split(',');
const WOMEN = 'Anna,Mária,Erzsébet,Katalin,Ilona,Éva,Zsuzsanna,Margit,Judit,Ágnes,Andrea,Erika,Krisztina,Mónika,Edit,Gabriella,Szilvia,Anita,Nikolett,Réka,Eszter,Dóra,Zsófia,Luca,Hanna,Lili,Emma,Boglárka,Fanni,Viktória,Orsolya,Petra,Klára,Piroska,Rozália,Teréz,Júlia,Noémi,Tímea,Beáta'.split(',');
const PERSONAS: Persona[] = ['cheerful', 'grumpy', 'shy', 'chatty', 'sporty', 'nostalgic', 'dreamy'];
const HOBBIES: Hobby[] = ['fishing', 'dog', 'jogging', 'football', 'gardening', 'photography', 'hiking', 'reading', 'cycling', 'cooking'];
export const JOB: Record<PlaceCat, string> = {
  grocery: 'shop assistant', bakery: 'baker', cafe: 'barista', restaurant: 'cook', pub: 'innkeeper', fastfood: 'pizza maker', clothes: 'fashion seller', hardware: 'hardware seller', garage: 'mechanic', carwash: 'car wash attendant', fuel: 'petrol station attendant', cardealer: 'car dealer', bikes: 'bicycle mechanic', pharmacy: 'pharmacist', doctor: 'doctor',
  beauty: 'hairdresser', bank: 'bank clerk', post: 'postal clerk', townhall: 'town clerk', library: 'librarian', culture: 'event organiser', school: 'teacher', gym: 'trainer', tobacco: 'kiosk keeper', florist: 'florist', gifts: 'shopkeeper', electronics: 'electrician', hotel: 'receptionist', church: 'verger', office: 'office worker', garden: 'gardener', petshop: 'pet shop keeper', stable: 'riding instructor',
};

/** The residents. Everything is derived from a fixed seed, so the same people live in the same houses in every game. */
export class Town {
  list: Person[] = [];
  byId = new Map<string, Person>();
  staff = new Map<number, Person[]>(); // place id -> people
  private plans = new Map<string, { day: number; slots: Slot[] }>();

  constructor(private map: MapData, private idx: WorldIndex, private places: Places, private props: Props) {
    const r = rng(20931);
    const houses = map.buildings.filter((b) => (b.type === 'house' || b.type === 'apartments') && b.street && b.area > 55 && b.cz < 3000);
    const adults: Person[] = [];
    const homes = new Set<number>();
    let n = 0;
    while (this.list.length < 620) {
      // homes cluster around the two historic centres
      const h = houses[Math.floor(r() * houses.length)], dc = Math.min(Math.hypot(h.cx, h.cz), Math.hypot(h.cx + 1100, h.cz - 1050), Math.hypot(h.cx - 500, h.cz + 350));
      if (homes.has(h.id) || r() < Math.min(0.85, dc / 1900)) continue;
      homes.add(h.id);
      const fam = pick(r, FAMILY), size = r() < 0.3 ? 1 : r() < 0.55 ? 2 : r() < 0.75 ? 3 : 4, old = r() < 0.27;
      for (let k = 0; k < size; k++) {
        const kid = k >= 2, female = k === 0 ? r() < 0.5 : k === 1 ? !this.list[this.list.length - 1].female : r() < 0.5, age = kid ? 16 + Math.floor(r() * 4) : old ? 64 + Math.floor(r() * 20) : 24 + Math.floor(r() * 36);
        const first = pick(r, female ? WOMEN : MEN), L = randomLook(rng(9000 + n), age, female);
        const p: Person = {
          id: `p${n}`, n: n++, name: `${fam} ${first}`, first, family: fam, age, female, look: L, role: kid ? 'pupil' : old ? 'pensioner' : 'home', persona: pick(r, PERSONAS), hobby: pick(r, HOBBIES),
          home: h, hx: h.doorX + Math.sin(h.doorA) * 1.3, hz: h.doorZ + Math.cos(h.doorA) * 1.3, shift: [8, 16], job: kid ? 'student' : old ? 'pensioner' : 'commuter', dog: false,
        };
        if (p.persona === 'sporty' && r() < 0.6) p.hobby = pick(r, ['jogging', 'football', 'cycling'] as Hobby[]);
        p.dog = p.hobby === 'dog' || r() < 0.08;
        this.list.push(p);
        this.byId.set(p.id, p);
        if (!kid && !old) adults.push(p);
      }
    }
    // staff every business with the closest free adults, two shifts where opening hours are long
    const order = [...places.list].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    for (const pl of order) {
      const c = CAT_INFO[pl.cat], len = c.close - c.open, need = len > 9 && ['grocery', 'restaurant', 'cafe', 'fuel', 'pub', 'fastfood', 'gym', 'hotel', 'clothes'].includes(pl.cat) ? 2 : 1;
      for (let k = 0; k < need; k++) {
        let b = -1, d = 1e12;
        for (let i = 0; i < adults.length; i++) { const q = (adults[i].hx - pl.x) ** 2 + (adults[i].hz - pl.z) ** 2 + hash2(i, pl.id) * 4e5; if (q < d) (d = q), (b = i); }
        if (b < 0) break;
        const p = adults.splice(b, 1)[0];
        p.role = 'staff';
        p.work = pl;
        p.job = JOB[pl.cat];
        p.shift = need === 2 ? (k ? [c.open + len / 2, c.close] : [c.open, c.open + len / 2]) : [c.open, c.close];
        this.staff.set(pl.id, [...(this.staff.get(pl.id) ?? []), p]);
      }
    }
    for (const p of adults) (p.role = r() < 0.72 ? 'commuter' : 'home'), (p.job = p.role === 'commuter' ? pick(r, ['engineer in Budapest', 'nurse in Budapest', 'warehouse worker', 'programmer', 'driver', 'accountant', 'electrician', 'designer']) : pick(r, ['stay-at-home parent', 'freelance translator', 'painter', 'potter', 'writer', 'beekeeper']));
  }

  private bench(x: number, z: number, seed: number, maxR = 900): number {
    let b = -1, d = 1e12;
    this.props.seats.forEach((s, i) => { const q = Math.hypot(s.x - x, s.z - z) * (0.6 + hash2(i, seed) * 1.4); if (q < d) (d = q), (b = i); });
    return d < maxR ? b : -1;
  }
  private near(p: Person, cats: PlaceCat[], seed: number): Place | null {
    let b: Place | null = null, d = 1e12;
    for (const q of this.places.list) if (cats.includes(q.cat)) { const e = Math.hypot(q.x - p.hx, q.z - p.hz) * (0.6 + hash2(q.id, seed, p.n) * 1.2); if (e < d) (d = e), (b = q); }
    return b;
  }
  private spotNear(x: number, z: number, r: number, seed: number): [number, number] {
    for (let i = 0; i < 8; i++) { const a = hash2(seed, i, 5) * 6.283, d = r * (0.3 + hash2(seed, i, 6) * 0.7), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d; if (this.idx.buildingGap(px, pz, 2) > 1.2 && this.idx.roadGap(px, pz, 1) > 0.4) return [px, pz]; }
    return [x, z];
  }

  /** The plan of one resident for one day: a sorted list of what they do from when. */
  plan(p: Person, day: number): Slot[] {
    const c = this.plans.get(p.id);
    if (c && c.day === day) return c.slots;
    const H = (k: number) => hash2(p.n, day, k), S: Slot[] = [], weekend = day % 7 >= 5, add = (from: number, kind: ActKind, x: number, z: number, h: number, label: string, o: Partial<Slot> = {}) => { S.push({ from, kind, x, z, h, label, ...o }); };
    const home = (t: number, garden = false) => add(t, garden ? 'garden' : 'home', p.hx, p.hz, p.home.doorA, garden ? 'working in the garden' : 'at home');
    const sit = (t: number, near?: [number, number]) => { const i = this.bench(near?.[0] ?? p.hx, near?.[1] ?? p.hz, p.n * 7 + day); if (i < 0) return home(t); const s = this.props.seats[i]; add(t, 'sit', s.x, s.z, s.a, p.hobby === 'reading' ? 'reading on a bench' : 'sitting on a bench', { seat: i }); };
    const shop = (t: number, cats: PlaceCat[], kind: 'shop' | 'terrace' = 'shop') => { const q = this.near(p, cats, day); if (q) add(t, kind, q.x, q.z, 0, kind === 'shop' ? `shopping at ${q.name}` : `having something at ${q.name}`, { place: q }); };
    const play = (t: number) => { const f = [...this.props.pitches].sort((a, b) => Math.hypot(a.x - p.hx, a.z - p.hz) - Math.hypot(b.x - p.hx, b.z - p.hz))[Math.floor(H(31) * 2)]; if (!f) return home(t); const a = H(32) * 6.28, q = 4 + H(33) * 8; add(t, 'play', f.x + Math.sin(a) * q, f.z + Math.cos(a) * q, a, `playing ${f.sport === 'basketball' ? 'basketball' : 'football'}`); };
    const fish = (t: number) => { const P = this.props.piers; if (!P.length) return home(t); const q = P[Math.floor(hash2(p.n, 77) * P.length)], s = (H(34) - 0.5) * 1.2; add(t, 'fish', q.x + Math.cos(q.a) * s, q.z - Math.sin(q.a) * s, q.a, 'fishing'); };
    const view = (t: number) => { const L = LANDMARKS.filter((l) => l.view || l.photo), l = L[Math.floor(H(35) * L.length)], q = this.spotNear(l.x, l.z, Math.min(18, l.r * 0.4), p.n + day); add(t, 'view', q[0], q[1], Math.atan2(l.x - q[0], l.z - q[1]), `enjoying ${l.name}`); };
    const chat = (t: number) => { // two people meet at the same corner because the seed only depends on the pair
      const k = p.n >> 1, spots: [number, number][] = [[-8, 14], [12, 26], [-1150, 1000], [-1105, 1012], [470, -340], [500, -505], [830, -640], [90, 96]], c0 = spots[Math.floor(hash2(k, day, 41) * spots.length)], q = this.spotNear(c0[0], c0[1], 14, k * 3 + day), s = p.n & 1 ? 0.55 : -0.55;
      add(t, 'chat', q[0] + s, q[1], s > 0 ? -Math.PI / 2 : Math.PI / 2, 'chatting with a friend');
    };
    const free = (t: number, k: number) => { // leisure according to hobby
      const q = H(k);
      if (p.hobby === 'fishing' && q < 0.7) fish(t);
      else if (p.hobby === 'football' && q < 0.75) play(t);
      else if ((p.hobby === 'photography' || p.hobby === 'hiking') && q < 0.6) view(t);
      else if (p.hobby === 'gardening' && q < 0.7) home(t, true);
      else if (p.persona === 'sporty' && q < 0.4) { const g = this.props.playgrounds[0]; if (g) { const s = this.spotNear(g.x, g.z, 12, p.n); add(t, 'exercise', s[0], s[1], H(k + 1) * 6, 'working out'); } else play(t); }
      else if (q < 0.35) sit(t);
      else if (q < 0.55) shop(t, ['cafe', 'restaurant', 'pub', 'fastfood'], 'terrace');
      else if (q < 0.72) chat(t);
      else if (q < 0.86) shop(t, ['grocery', 'bakery', 'hardware', 'clothes', 'gifts', 'florist', 'pharmacy']);
      else home(t, q < 0.93);
    };
    add(0, 'home', p.hx, p.hz, 0, 'asleep');
    const j = (k: number, w = 0.5) => (H(k) - 0.5) * w;
    if (p.role === 'staff' && p.work && !(weekend && ['school', 'office', 'bank', 'post', 'townhall', 'doctor'].includes(p.work.cat))) {
      const [a, b] = p.shift, w = p.work;
      if (a > 9.5) free(8.6 + j(1), 2);
      if (a > 12.5) home(11.5 + j(3));
      add(a - 0.1, 'work', w.x, w.z, 0, `working at ${w.name}`, { place: w });
      if (b < 20.5) { if (H(4) < 0.4) shop(b + 0.05, ['grocery', 'bakery']); else free(b + 0.05, 5); }
      if (b < 18) free(b + 1.6, 6);
      home(Math.min(23.8, Math.max(b + 0.4, 19.5 + H(7) * 2.4)));
    } else if (p.role === 'commuter' && !weekend) {
      const s = this.map.busStops, st = [...s.keys()].sort((x, y) => Math.hypot(s[x].x - p.hx, s[x].z - p.hz) - Math.hypot(s[y].x - p.hx, s[y].z - p.hz))[0], B = s[st], o = (hash2(p.n, 3) - 0.5) * 3;
      add(6 + H(1) * 1.6, 'bus', B.x + Math.cos(B.face) * o, B.z - Math.sin(B.face) * o, B.face, 'waiting for the bus');
      add(8.1 + j(2, 0.6), 'away', p.hx, p.hz, 0, 'at work in the city');
      const back = 16 + H(3) * 1.8;
      if (H(4) < 0.35) shop(back, ['grocery', 'bakery', 'pharmacy']);
      else free(back, 5);
      if (H(8) < 0.5) free(18 + H(6), 7);
      home(19.6 + H(9) * 2.6);
    } else if (p.role === 'pupil' && !weekend) {
      const sc = this.near(p, ['school'], 1);
      home(6.8);
      if (sc) add(7.7, 'work', sc.x, sc.z, 0, `at school`, { place: sc });
      if (H(1) < 0.6) play(14.6 + H(2)); else free(14.4 + H(2), 3);
      if (H(4) < 0.45) sit(17 + H(5), [0, 0]); else free(17 + H(5), 6);
      home(19 + H(7) * 1.6);
    } else {
      home(6.4 + H(1));
      if (H(2) < 0.55) shop(8 + H(3) * 1.6, ['bakery', 'grocery', 'post', 'pharmacy']);
      free(9.6 + H(4) * 1.2, 5);
      if (H(6) < 0.7) home(12 + H(7) * 0.8);
      free(14 + H(8) * 1.2, 9);
      free(16.4 + H(10) * 1.2, 11);
      home(18.6 + H(12) * 2.6);
    }
    S.sort((a, b) => a.from - b.from);
    this.plans.set(p.id, { day, slots: S });
    return S;
  }
  at(p: Person, day: number, hour: number): Slot {
    const S = this.plan(p, day);
    let r = S[0];
    for (const s of S) if (s.from <= hour) r = s; else break;
    return r;
  }
  /** Who serves customers at a place right now (null when closed). */
  onDuty(pl: Place, hour: number): Person | null {
    for (const p of this.staff.get(pl.id) ?? []) if (hour >= p.shift[0] - 0.01 && hour < p.shift[1]) return p;
    // small places without a rostered resident get a stand-in, the same one all day
    for (let i = 0; i < 40; i++) { const p = this.list[(pl.id * 37 + i * 101) % this.list.length]; if (p.role !== 'staff' && p.age > 18) return p; }
    return null;
  }
  random(r: Rng = Math.random) { return pick(r, this.list); }
}
export const relLevel = (v: number) => (v >= 75 ? 'Close friend' : v >= 40 ? 'Friend' : v >= 12 ? 'Acquaintance' : v < -10 ? 'Dislikes you' : 'Stranger');
