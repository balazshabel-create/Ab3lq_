import { GridIndex } from '../core/grid';
import { segDist2 } from '../core/math';
import type { Edge, MapData } from './mapdata';

interface Strip { ax: number; ay: number; az: number; bx: number; by: number; bz: number; hw: number }
export interface DeckPoint { x: number; y: number; z: number; s: number; ramp?: boolean }

export type Collider =
  | { k: 0; x: number; z: number; r: number; y0: number; y1: number }
  | { k: 1; ax: number; az: number; bx: number; bz: number; r: number; y0: number; y1: number };

/**
 * Walkable surfaces above the terrain (bridge decks, viaduct, platforms) and solid 2.5D colliders
 * (walls, fences, trunks). Everything has a vertical range so one can pass under and over bridges.
 */
export class Surfaces {
  strips: Strip[] = [];
  private grid = new GridIndex(24);
  colliders: Collider[] = [];
  private cgrid = new GridIndex(12);
  /** extra dynamic colliders provided by streamed content (near trees, parked cars) */
  dynamic: ((x: number, z: number, r: number, out: Collider[]) => void)[] = [];

  constructor(private map: MapData) {}

  addStrip(ax: number, ay: number, az: number, bx: number, by: number, bz: number, hw: number) {
    const id = this.strips.push({ ax, ay, az, bx, by, bz, hw }) - 1;
    this.grid.insert(id, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw);
  }
  addSeg(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, r = 0.08) {
    const id = this.colliders.push({ k: 1, ax, az, bx, bz, r, y0, y1 }) - 1;
    this.cgrid.insert(id, Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r);
  }
  addCircle(x: number, z: number, r: number, y0: number, y1: number) {
    const id = this.colliders.push({ k: 0, x, z, r, y0, y1 }) - 1;
    this.cgrid.insert(id, x - r, z - r, x + r, z + r);
  }

  /** Register a bridge edge; adds short ramps when the ground does not quite meet the deck ends. */
  addDeck(e: Edge, hw: number): DeckPoint[] {
    const n = e.pts.length / 2, P: DeckPoint[] = [];
    for (let i = 0; i < n; i++) P.push({ x: e.pts[i * 2], z: e.pts[i * 2 + 1], y: e.deck![i] + 0.06, s: e.cum[i] });
    const ext = (a: DeckPoint, b: DeckPoint, dir: number) => {
      const l = Math.hypot(a.x - b.x, a.z - b.z) || 1, dx = (a.x - b.x) / l, dz = (a.z - b.z) / l, gap = a.y - this.map.height(a.x + dx * 2, a.z + dz * 2);
      const len = Math.min(18, Math.max(1.5, gap * 7));
      const x = a.x + dx * len, z = a.z + dz * len;
      return { x, z, y: this.map.height(x, z) - 0.02, s: a.s + dir * len, ramp: true } as DeckPoint;
    };
    P[0].ramp = P[n - 1].ramp = true;
    const first = ext(P[0], P[1], -1), last = ext(P[n - 1], P[n - 2], 1);
    if (n === 2) {
      // keep parapets on two-point bridges: the end points are flagged as ramp only towards the extensions
      P[0].ramp = P[1].ramp = false;
    }
    const out = [first, ...P, last];
    for (let i = 0; i < out.length - 1; i++) this.addStrip(out[i].x, out[i].y, out[i].z, out[i + 1].x, out[i + 1].y, out[i + 1].z, hw);
    for (let i = 0; i < P.length - 1; i++) {
      const A = P[i], B = P[i + 1], L = Math.hypot(B.x - A.x, B.z - A.z) || 1, nx = (-(B.z - A.z) / L) * hw, nz = ((B.x - A.x) / L) * hw, y = Math.min(A.y, B.y);
      for (const s of [-1, 1]) this.addSeg(A.x + nx * s, A.z + nz * s, B.x + nx * s, B.z + nz * s, y - 0.4, Math.max(A.y, B.y) + 1.1, 0.1);
    }
    return out;
  }

  /** Highest walkable surface not above `y + step`. */
  ground(x: number, z: number, y = 1e9, step = 0.7): number {
    let h = this.map.height(x, z);
    for (const id of this.grid.near(x, z, 0.01)) {
      const s = this.strips[id], [d2, t] = segDist2(x, z, s.ax, s.az, s.bx, s.bz);
      if (d2 > s.hw * s.hw) continue;
      const v = s.ay + (s.by - s.ay) * t;
      if (v > h && v <= y + step) h = v;
    }
    return h;
  }

  private tmp: Collider[] = [];
  near(x: number, z: number, r: number): Collider[] {
    const o = this.tmp;
    o.length = 0;
    for (const id of this.cgrid.near(x, z, r)) o.push(this.colliders[id]);
    for (const f of this.dynamic) f(x, z, r, o);
    return o;
  }

  /** Push a vertical capsule out of everything solid. Returns true if something was hit. */
  resolve(p: { x: number; z: number }, r: number, y0: number, y1: number, hit?: { nx: number; nz: number }): boolean {
    let any = false;
    const cs = this.near(p.x, p.z, r + 0.6);
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const c of cs) {
        if (y1 < c.y0 || y0 > c.y1) continue;
        let cx: number, cz: number;
        if (c.k === 0) (cx = c.x), (cz = c.z);
        else {
          const t = segDist2(p.x, p.z, c.ax, c.az, c.bx, c.bz)[1];
          (cx = c.ax + (c.bx - c.ax) * t), (cz = c.az + (c.bz - c.az) * t);
        }
        const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz), m = r + c.r;
        if (d >= m) continue;
        let nx = dx / (d || 1), nz = dz / (d || 1);
        if (d < 1e-4) (nx = 1), (nz = 0);
        p.x = cx + nx * m;
        p.z = cz + nz * m;
        if (hit) (hit.nx = nx), (hit.nz = nz);
        any = moved = true;
      }
      if (!moved) break;
    }
    return any;
  }
  /** First blocking distance along a horizontal ray (camera, sight lines). */
  raycast(x: number, z: number, dx: number, dz: number, len: number, y: number, dy: number, pad = 0.15): number {
    let best = len;
    for (const c of this.near(x + (dx * len) / 2, z + (dz * len) / 2, len / 2 + 1)) {
      if (c.k === 0 && c.r < 0.6) continue;
      if (c.k === 1) {
        const ex = c.bx - c.ax, ez = c.bz - c.az, den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((c.ax - x) * ez - (c.az - z) * ex) / den, u = ((c.ax - x) * dz - (c.az - z) * dx) / den;
        if (t < 0 || t > best || u < -0.02 || u > 1.02) continue;
        const yy = y + dy * t;
        if (yy < c.y0 || yy > c.y1) continue;
        best = Math.max(0, t - pad);
      }
    }
    return best;
  }
}
