import { hash2, segDist2 } from '../core/math';
import type { WorldIndex } from './index';
import type { MapData, Poi } from './mapdata';

export type PlaceCat =
  | 'grocery' | 'bakery' | 'cafe' | 'restaurant' | 'pub' | 'fastfood' | 'clothes' | 'hardware' | 'garage' | 'carwash' | 'fuel' | 'cardealer' | 'bikes' | 'pharmacy' | 'doctor'
  | 'beauty' | 'bank' | 'post' | 'townhall' | 'library' | 'culture' | 'school' | 'gym' | 'tobacco' | 'florist' | 'gifts' | 'electronics' | 'hotel' | 'church' | 'office' | 'garden' | 'petshop' | 'stable';

const CAT: Record<string, PlaceCat> = {
  supermarket: 'grocery', convenience: 'grocery', greengrocer: 'grocery', butcher: 'grocery', beverages: 'grocery', deli: 'grocery', farm: 'grocery', variety_store: 'grocery', wholesale: 'grocery', confectionery: 'grocery', health: 'grocery',
  bakery: 'bakery', pastry: 'cafe', cafe: 'cafe', ice_cream: 'cafe', chocolate: 'gifts', restaurant: 'restaurant', fast_food: 'fastfood', pub: 'pub', nightclub: 'pub', wine: 'pub', winery: 'pub',
  clothes: 'clothes', shoes: 'clothes', bag: 'clothes', sports: 'clothes', outdoor: 'clothes', fashion_accessories: 'clothes', jewelry: 'gifts', tailor: 'clothes', baby_goods: 'clothes', optician: 'gifts',
  doityourself: 'hardware', hardware: 'hardware', paint: 'hardware', houseware: 'hardware', interior_decoration: 'hardware', furniture: 'hardware', trade: 'hardware',
  car_repair: 'garage', car_parts: 'garage', tyres: 'garage', car_wash: 'carwash', fuel: 'fuel', car: 'cardealer', motorcycle: 'cardealer', bicycle: 'bikes',
  pharmacy: 'pharmacy', chemist: 'pharmacy', cosmetics: 'pharmacy', perfumery: 'pharmacy', doctors: 'doctor', clinic: 'doctor', dentist: 'doctor', veterinary: 'doctor',
  hairdresser: 'beauty', beauty: 'beauty', massage: 'beauty', bank: 'bank', post_office: 'post', townhall: 'townhall', library: 'library', museum: 'library', community_centre: 'culture', theatre: 'culture', events_venue: 'culture',
  school: 'school', kindergarten: 'school', childcare: 'school', language_school: 'school', dance: 'gym', fitness_centre: 'gym', sports_centre: 'gym', tobacco: 'tobacco', florist: 'florist', garden_centre: 'garden', art: 'gifts', books: 'gifts', stationery: 'gifts',
  toys: 'gifts', gift: 'gifts', electronics: 'electronics', computer: 'electronics', hotel: 'hotel', guest_house: 'hotel', hostel: 'hotel', place_of_worship: 'church', pet: 'petshop', horse_riding: 'stable', laundry: 'office',
};
/** opening hours, sign colour, generic label */
export const CAT_INFO: Record<PlaceCat, { open: number; close: number; color: string; label: string; icon: string }> = {
  grocery: { open: 6, close: 21, color: '#b3322b', label: 'Élelmiszer', icon: '🛒' }, bakery: { open: 6, close: 18, color: '#8a5a2b', label: 'Pékség', icon: '🥐' }, cafe: { open: 7, close: 20, color: '#5d4037', label: 'Kávézó', icon: '☕' },
  restaurant: { open: 11, close: 22, color: '#7a2e2e', label: 'Étterem', icon: '🍽️' }, pub: { open: 10, close: 24, color: '#2f4a35', label: 'Söröző', icon: '🍺' }, fastfood: { open: 10, close: 22, color: '#c2571a', label: 'Gyorsétterem', icon: '🍕' },
  clothes: { open: 9, close: 20, color: '#22252b', label: 'Ruházat', icon: '👕' }, hardware: { open: 7, close: 18, color: '#c56a12', label: 'Barkács', icon: '🔨' }, garage: { open: 7, close: 18, color: '#31465c', label: 'Autószerviz', icon: '🔧' },
  carwash: { open: 7, close: 20, color: '#1c6fa8', label: 'Autómosó', icon: '🫧' }, fuel: { open: 0, close: 24, color: '#1f6b46', label: 'Benzinkút', icon: '⛽' }, cardealer: { open: 9, close: 18, color: '#25364a', label: 'Autókereskedés', icon: '🚗' },
  bikes: { open: 9, close: 18, color: '#2a7a6a', label: 'Kerékpár', icon: '🚲' }, pharmacy: { open: 8, close: 19, color: '#1d7a4c', label: 'Gyógyszertár', icon: '➕' }, doctor: { open: 8, close: 17, color: '#3b7ea8', label: 'Rendelő', icon: '🩺' },
  beauty: { open: 9, close: 18, color: '#8c4a78', label: 'Szépségszalon', icon: '💇' }, bank: { open: 8, close: 17, color: '#22563c', label: 'Bank', icon: '🏦' }, post: { open: 8, close: 17, color: '#1f5a3d', label: 'Posta', icon: '✉️' },
  townhall: { open: 8, close: 16, color: '#34435c', label: 'Városháza', icon: '🏛️' }, library: { open: 9, close: 18, color: '#4a4a72', label: 'Könyvtár', icon: '📚' }, culture: { open: 9, close: 22, color: '#5a3a68', label: 'Művelődési ház', icon: '🎭' },
  school: { open: 7, close: 17, color: '#4a6a3a', label: 'Iskola', icon: '🏫' }, gym: { open: 6, close: 22, color: '#a03a2a', label: 'Edzőterem', icon: '🏋️' }, tobacco: { open: 6, close: 22, color: '#4a3428', label: 'Dohánybolt', icon: '🚬' },
  florist: { open: 8, close: 18, color: '#2f7a46', label: 'Virágbolt', icon: '💐' }, gifts: { open: 9, close: 18, color: '#7a4a28', label: 'Ajándék', icon: '🎁' }, electronics: { open: 9, close: 18, color: '#274a86', label: 'Elektronika', icon: '🔌' },
  hotel: { open: 0, close: 24, color: '#6a5a2a', label: 'Szállás', icon: '🛏️' }, church: { open: 8, close: 19, color: '#6a5a4a', label: 'Templom', icon: '⛪' }, office: { open: 8, close: 17, color: '#44505c', label: 'Iroda', icon: '🏢' },
  garden: { open: 8, close: 18, color: '#3a6a2a', label: 'Kertészet', icon: '🌱' }, petshop: { open: 9, close: 19, color: '#1f7a7a', label: 'Állateledel', icon: '🐾' }, stable: { open: 8, close: 18, color: '#6a4a2a', label: 'Lovarda', icon: '🐎' },
};

/** English names for the interface; the signs in town stay Hungarian. */
export const CAT_EN: Record<PlaceCat, string> = {
  grocery: 'food shop', bakery: 'bakery', cafe: 'café', restaurant: 'restaurant', pub: 'pub', fastfood: 'fast food', clothes: 'clothes', hardware: 'hardware store', garage: 'car repair', carwash: 'car wash', fuel: 'petrol station', cardealer: 'vehicle dealer', bikes: 'bicycles', pharmacy: 'pharmacy', doctor: 'doctor',
  beauty: 'hairdresser', bank: 'bank', post: 'post office', townhall: 'town hall', library: 'library and museum', culture: 'community centre', school: 'school', gym: 'gym', tobacco: 'tobacco and lottery', florist: 'florist', gifts: 'gifts', electronics: 'electronics', hotel: 'guest house', church: 'church', office: 'office', garden: 'garden centre', petshop: 'pet shop', stable: 'riding school',
};

/** A usable business or public building with a front door on the street. */
export interface Place {
  id: number; poi: Poi; cat: PlaceCat; name: string; building: number;
  /** door position on the facade, outward normal, standing point in front */
  dx: number; dz: number; nx: number; nz: number; x: number; z: number; y: number;
}

export class Places {
  list: Place[] = [];
  atms: { x: number; z: number; nx: number; nz: number; y: number; name: string }[] = [];

  constructor(private map: MapData, private idx: WorldIndex) {
    const taken: [number, number][] = [];
    for (const p of map.pois) {
      if (p.kind === 'atm' || (p.kind === 'bank' && p.building >= 0)) {
        const w = this.wall(p.building, p.x, p.z, taken, p.kind === 'bank' ? 1.8 : 0.8);
        if (w) this.atms.push({ x: w.x, z: w.z, nx: w.nx, nz: w.nz, y: w.y, name: p.name || 'ATM' });
      }
      const cat = /lovarda|lovas/i.test(p.name) ? 'stable' : CAT[p.kind];
      if (!cat || !['shop', 'amenity', 'leisure', 'tourism', 'craft'].includes(p.key)) continue;
      const w = p.building >= 0 ? this.wall(p.building, p.x, p.z, taken, 1.5) : null;
      const a = hash2(p.id, 1) * 6.28, y = map.height(p.x, p.z);
      const q = w ?? { x: p.x, z: p.z, nx: Math.sin(a), nz: Math.cos(a), y };
      this.list.push({ id: this.list.length, poi: p, cat, name: p.name || CAT_INFO[cat].label, building: p.building, dx: q.x, dz: q.z, nx: q.nx, nz: q.nz, x: q.x + q.nx * 1.2, z: q.z + q.nz * 1.2, y: q.y });
    }
  }

  /** Best spot for an entrance: the wall next to the map marker, preferring sides that face a road or square. */
  private wall(bi: number, x: number, z: number, taken: [number, number][], half: number) {
    if (bi < 0) return null;
    const b = this.map.buildings[bi], p = b.poly, n = p.length / 2;
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
    const sg = area > 0 ? 1 : -1;
    let best: { x: number; z: number; nx: number; nz: number; y: number } | null = null, bs = 1e9;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], ex = p[j * 2] - ax, ez = p[j * 2 + 1] - az, L = Math.hypot(ex, ez);
      if (L < half * 2 + 0.4) continue;
      const nx = (ez / L) * sg, nz = (-ex / L) * sg;
      const t0 = Math.min(1 - half / L, Math.max(half / L, segDist2(x, z, ax, az, ax + ex, az + ez)[1]));
      for (const o of [0, 2.6, -2.6, 5.2, -5.2, 8, -8]) {
        const t = t0 + o / L;
        if (t < half / L || t > 1 - half / L) continue;
        const px = ax + ex * t, pz = az + ez * t;
        if (taken.some(([a, c]) => (a - px) ** 2 + (c - pz) ** 2 < 6)) continue;
        const ox = px + nx * 1.6, oz = pz + nz * 1.6;
        if (this.idx.buildingGap(ox, oz, 1.2) < 0.5) continue;
        const s = Math.hypot(px - x, pz - z) + Math.min(14, Math.max(0, this.idx.roadGap(px + nx * 5, pz + nz * 5, 16))) * 0.8 + Math.abs(o) * 0.2;
        if (s < bs) (bs = s), (best = { x: px, z: pz, nx, nz, y: Math.max(this.map.height(ox, oz), b.base - 0.3) });
      }
    }
    if (best) taken.push([best.x, best.z]);
    return best;
  }
  near(x: number, z: number, r: number): Place[] {
    return this.list.filter((p) => Math.abs(p.x - x) < r && Math.abs(p.z - z) < r);
  }
  nearest(x: number, z: number, ok: (p: Place) => boolean): Place | null {
    let b: Place | null = null, d = 1e12;
    for (const p of this.list) { const q = (p.x - x) ** 2 + (p.z - z) ** 2; if (q < d && ok(p)) (d = q), (b = p); }
    return b;
  }
}
export const isOpen = (p: Place, hour: number) => { const c = CAT_INFO[p.cat]; return hour >= c.open && hour < c.close; };
