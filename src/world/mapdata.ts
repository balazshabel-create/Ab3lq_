import { decodePng } from '../core/png';
import { polyCenter } from '../core/math';

export interface Meta {
  x0: number; z0: number; w: number; h: number; cell: number; chunk: number; nx: number; nz: number; unit: number;
  lat0: number; lon0: number; kx: number; ky: number;
  horizon: { n: number; step: number; x0: number; z0: number };
  attribution: string;
}

/** Road classes, ids shared with the bake script. */
export const RC = {
  motorway: 0, motorwayLink: 1, trunk: 2, trunkLink: 3, primary: 4, secondary: 5, tertiary: 6, unclassified: 7, residential: 8,
  living: 9, service: 10, track: 11, cycleway: 12, pedestrian: 13, footway: 14, path: 15, steps: 16, rail: 20,
} as const;
export const EF = {
  drive: 1, walk: 2, bridge: 4, unpaved: 8, oneway: 16, reverse: 32, tunnel: 64, priv: 128, roundabout: 256, viaduct: 512, main: 1024,
} as const;

export interface Edge {
  id: number; a: number; b: number; cls: number; width: number; flags: number; speed: number; name: string; lanes: number;
  /** x,z pairs in metres */ pts: Float32Array;
  /** deck heights per point, bridges only */ deck?: Float32Array;
  /** cumulative length per point */ cum: Float32Array; len: number;
}
export interface RoadNode { x: number; z: number; flag: number; edges: number[] }

export interface Building {
  id: number; type: string; levels: number; roof: number; base: number; doorX: number; doorZ: number; doorA: number;
  street: string; number: string; poly: Float32Array; name: string; cx: number; cz: number; area: number;
  /** wall height above base */ height: number;
  roofAngle: number; rects: { x: number; z: number; w: number; d: number }[];
  poi?: Poi;
}
export interface Poi { id: number; key: string; kind: string; name: string; x: number; z: number; building: number }
export interface Water { n: string; l: number; o: Float32Array; h: Float32Array[] }
export interface BusStop { id: number; x: number; z: number; face: number; name: string; shelter: boolean }

export interface Features {
  water: Water[]; streams: { n: string; w: number; p: number[] }[]; cliffs: { n: string; h: number; p: number[] }[];
  barriers: [number, number[]][]; trees: number[][]; benches: number[][]; lamps: number[][]; poles: number[][]; towers: number[][];
  masts: number[][]; bins: number[][]; crosses: [number, number, number, string][]; stones: number[][]; hunting: number[][];
  boards: [number, number, number, string][]; springs: [number, number, string][]; power: [number, number[]][]; street: number[][];
  spots: number[][]; areas: [number, string, string, string, number[]][]; pools: number[][];
  viaduct: { level: number; decks: number[][][] }; rels: [string, number, number[]][]; busLines: [string, number[]][];
}

const dm = (a: ArrayLike<number>) => Float32Array.from(a as number[], (v) => v / 10);

export class MapData {
  meta!: Meta;
  heights!: Float32Array;
  cover!: Uint8Array;
  horizon!: Float32Array;
  nodes: RoadNode[] = [];
  edges: Edge[] = [];
  buildings: Building[] = [];
  pois: Poi[] = [];
  busStops: BusStop[] = [];
  f!: Features;

  async load(base: string, progress: (f: number, label: string) => void) {
    const sizes: Record<string, number> = { 'meta.json': 1, 'terrain.png': 2500, 'horizon.png': 32, 'roads.json': 680, 'buildings.json': 950, 'features.json': 520 };
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    let done = 0;
    const get = async (n: string) => {
      const r = await fetch(base + n);
      if (!r.ok) throw new Error(`Map file ${n}: HTTP ${r.status}`);
      const b = await r.arrayBuffer();
      done += sizes[n];
      progress((done / total) * 0.7, 'Loading map data');
      return b;
    };
    const js = async (n: string) => JSON.parse(new TextDecoder().decode(await get(n)));
    const [meta, terr, hor, roads, blds, feat] = await Promise.all([
      js('meta.json'), get('terrain.png'), get('horizon.png'), js('roads.json'), js('buildings.json'), js('features.json'),
    ]);
    this.meta = meta;
    progress(0.72, 'Shaping hills and valleys');
    const t = await decodePng(terr);
    const n = t.w * t.h;
    this.heights = new Float32Array(n);
    this.cover = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 3) {
      this.heights[i] = ((t.data[p] << 8) | t.data[p + 1]) * meta.unit;
      this.cover[i] = t.data[p + 2];
    }
    const ho = await decodePng(hor);
    this.horizon = Float32Array.from({ length: ho.w * ho.h }, (_, i) => ((ho.data[i * 3] << 8) | ho.data[i * 3 + 1]) / 10);
    this.parse(roads, blds, feat);
  }

  parse(roads: any, blds: any, feat: any) {
    this.nodes = roads.nodes.map((a: number[]) => ({ x: a[0] / 10, z: a[1] / 10, flag: a[2], edges: [] }));
    this.edges = roads.edges.map((e: any[], id: number) => {
      const pts = dm(e[8]), k = pts.length / 2, cum = new Float32Array(k);
      for (let i = 1; i < k; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
      const o: Edge = { id, a: e[0], b: e[1], cls: e[2], width: e[3] / 10, flags: e[4], speed: e[5], name: roads.names[e[6]], lanes: e[7], pts, cum, len: cum[k - 1] };
      if (e[9]) o.deck = dm(e[9]);
      this.nodes[o.a].edges.push(id);
      if (o.b !== o.a) this.nodes[o.b].edges.push(id);
      return o;
    });
    const LH: Record<string, number> = { commercial: 3.6, industrial: 4.2, church: 4.2, castle: 4.3, school: 3.6, public: 3.7, shed: 2.3, garage: 2.6, chapel: 4.4, greenhouse: 3, roof: 4.6, ruins: 1.8, tank: 7 };
    this.buildings = blds.list.map((b: any[], id: number) => {
      const poly = dm(b[9]), type = blds.types[b[0]] as string, r = b[10] as number[];
      const [cx, cz] = polyCenter(poly);
      let area = 0;
      for (let i = 0, m = poly.length / 2, j = m - 1; i < m; j = i++) area += poly[j * 2] * poly[i * 2 + 1] - poly[i * 2] * poly[j * 2 + 1];
      const rects = [];
      for (let i = 1; i < r.length; i += 4) rects.push({ x: r[i] / 10, z: r[i + 1] / 10, w: r[i + 2] / 10, d: r[i + 3] / 10 });
      return {
        id, type, levels: b[1], roof: b[2], base: b[3] / 10, doorX: b[4] / 10, doorZ: b[5] / 10, doorA: (b[6] * Math.PI) / 180,
        street: roads.names[b[7]], number: b[8], poly, name: roads.names[b[11]], cx, cz, area: Math.abs(area) / 2,
        height: b[1] * (LH[type] ?? 2.95) + (type === 'church' ? 2 : 0.35), roofAngle: r.length ? r[0] / 1000 : 0, rects,
      } as Building;
    });
    const F = feat;
    this.f = F;
    F.water = F.water.map((w: any) => ({ n: w.n, l: w.l, o: dm(w.o), h: w.h.map(dm) }));
    this.pois = F.pois.map((p: any[], id: number) => ({ id, key: p[0], kind: p[1], name: p[2], x: p[3] / 10, z: p[4] / 10, building: p[5] }));
    for (const p of this.pois) if (p.building >= 0 && !this.buildings[p.building].poi) this.buildings[p.building].poi = p;
    this.busStops = F.busStops.map((s: any[], id: number) => ({ id, x: s[0] / 10, z: s[1] / 10, face: (s[2] * Math.PI) / 180, name: (s[3] || 'Megálló').replace('Biatorbágy, ', ''), shelter: !!s[4] }));
  }

  inWorld(x: number, z: number, m = 0) {
    const M = this.meta;
    return x > M.x0 + m && z > M.z0 + m && x < M.x0 + M.w - m && z < M.z0 + M.h - m;
  }

  /** Terrain height; identical triangulation to the near terrain mesh so feet and wheels touch the ground. */
  height(x: number, z: number): number {
    const M = this.meta;
    let u = (x - M.x0) / M.cell, v = (z - M.z0) / M.cell;
    u = u < 0 ? 0 : u > M.nx - 1.001 ? M.nx - 1.001 : u;
    v = v < 0 ? 0 : v > M.nz - 1.001 ? M.nz - 1.001 : v;
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * M.nx + i, H = this.heights;
    const b = H[k + 1], c = H[k + M.nx];
    if (fu + fv <= 1) {
      const a = H[k];
      return a + (b - a) * fu + (c - a) * fv;
    }
    const d = H[k + M.nx + 1];
    return d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
  }
  normal(x: number, z: number, o = { x: 0, y: 1, z: 0 }) {
    const e = 1.5, dx = this.height(x + e, z) - this.height(x - e, z), dz = this.height(x, z + e) - this.height(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    o.x = -dx / l;
    o.y = (2 * e) / l;
    o.z = -dz / l;
    return o;
  }
  coverAt(x: number, z: number): number {
    const M = this.meta, i = Math.floor((x - M.x0) / M.cell), j = Math.floor((z - M.z0) / M.cell);
    if (i < 0 || j < 0 || i >= M.nx - 1 || j >= M.nz - 1) return 0;
    return this.cover[j * M.nx + i];
  }
}
