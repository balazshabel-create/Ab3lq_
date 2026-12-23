import { GridIndex } from '../core/grid';
import { pointInPoly, segDist2 } from '../core/math';
import { type Edge, EF, type MapData, RC } from './mapdata';

/** Shared spatial look-ups over the static map. */
export class WorldIndex {
  edges = new GridIndex(64);
  buildings = new GridIndex(48);
  constructor(readonly map: MapData) {
    for (const e of map.edges) {
      const p = e.pts, w = e.width / 2 + 2;
      for (let i = 0; i + 3 < p.length; i += 2)
        this.edges.insert(e.id, Math.min(p[i], p[i + 2]) - w, Math.min(p[i + 1], p[i + 3]) - w, Math.max(p[i], p[i + 2]) + w, Math.max(p[i + 1], p[i + 3]) + w);
    }
    for (const b of map.buildings) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (let i = 0; i < b.poly.length; i += 2) (x0 = Math.min(x0, b.poly[i])), (x1 = Math.max(x1, b.poly[i])), (z0 = Math.min(z0, b.poly[i + 1])), (z1 = Math.max(z1, b.poly[i + 1]));
      this.buildings.insert(b.id, x0, z0, x1, z1);
    }
  }

  /** Clearance to the closest road surface (negative = on it). */
  roadGap(x: number, z: number, r = 6, minCls = 99): number {
    let best = r;
    for (const id of this.edges.near(x, z, r)) {
      const e = this.map.edges[id];
      if (e.cls > minCls && e.cls !== RC.rail) continue;
      const p = e.pts;
      for (let i = 0; i + 3 < p.length; i += 2) best = Math.min(best, Math.sqrt(segDist2(x, z, p[i], p[i + 1], p[i + 2], p[i + 3])[0]) - e.width / 2);
    }
    return best;
  }
  buildingGap(x: number, z: number, r = 4): number {
    let best = r;
    for (const id of this.buildings.near(x, z, r)) {
      const p = this.map.buildings[id].poly, n = p.length;
      if (pointInPoly(x, z, p)) return -1;
      for (let i = 0; i < n; i += 2) best = Math.min(best, Math.sqrt(segDist2(x, z, p[i], p[i + 1], p[(i + 2) % n], p[(i + 3) % n])[0]));
    }
    return best;
  }
  buildingAt(x: number, z: number): number {
    for (const id of this.buildings.near(x, z, 0.1)) if (pointInPoly(x, z, this.map.buildings[id].poly)) return id;
    return -1;
  }

  /** Closest edge accepted by the filter, searched in growing rings. */
  nearestEdge(x: number, z: number, ok: (e: Edge) => boolean, maxR = 600): { e: Edge; i: number; t: number; d: number; x: number; z: number } | null {
    for (let r = 30; ; r = Math.min(maxR, r * 2.5)) {
      let best: { e: Edge; i: number; t: number; d: number; x: number; z: number } | null = null;
      for (const id of this.edges.near(x, z, r)) {
        const e = this.map.edges[id];
        if (!ok(e)) continue;
        const p = e.pts;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const [d2, t] = segDist2(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]);
          if (!best || d2 < best.d) best = { e, i: i / 2, t, d: d2, x: p[i] + (p[i + 2] - p[i]) * t, z: p[i + 1] + (p[i + 3] - p[i + 1]) * t };
        }
      }
      if (best && best.d <= r * r) {
        best.d = Math.sqrt(best.d);
        return best;
      }
      if (r >= maxR) return null;
    }
  }
  streetName(x: number, z: number): string {
    const r = this.nearestEdge(x, z, (e) => !!e.name && e.cls <= 15 && !(e.flags & EF.bridge && e.cls > 8), 90);
    return r ? r.e.name : '';
  }
}
