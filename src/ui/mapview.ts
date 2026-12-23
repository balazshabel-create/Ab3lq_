import { Cover, COVER_RGB } from '../world/cover';
import type { WorldIndex } from '../world/index';
import { type Edge, EF, type MapData, RC } from '../world/mapdata';

export interface Marker { x: number; z: number; kind: 'mission' | 'job' | 'home' | 'car' | 'place' | 'waypoint' | 'bus' | 'event' | 'landmark'; label?: string; icon?: string; color?: string; /** not pinned to the edge of the minimap */ near?: boolean }

const LAND: Record<number, [number, number, number]> = { [Cover.forest]: [170, 190, 148], [Cover.scrub]: [193, 205, 168], [Cover.water]: [150, 186, 200], [Cover.wetland]: [176, 200, 190], [Cover.farmland]: [232, 224, 200], [Cover.vineyard]: [220, 216, 180], [Cover.orchard]: [208, 218, 176], [Cover.meadow]: [214, 222, 184], [Cover.open]: [224, 224, 196], [Cover.garden]: [226, 226, 206], [Cover.park]: [190, 214, 164], [Cover.pitch]: [168, 206, 160], [Cover.cemetery]: [190, 200, 176], [Cover.industrial]: [218, 214, 208], [Cover.rock]: [205, 200, 188], [Cover.sand]: [230, 216, 180], [Cover.parking]: [214, 214, 214], [Cover.construction]: [222, 216, 200], [Cover.plaza]: [230, 222, 208], [Cover.allotments]: [212, 220, 184], [Cover.ballast]: [206, 200, 192] };

/** Draws the real street network for the minimap and the full-screen map. */
export class MapView {
  private base: HTMLCanvasElement;
  constructor(private map: MapData, private idx: WorldIndex) {
    const M = map.meta, c = document.createElement('canvas'), W = Math.ceil(M.nx / 2), H = Math.ceil(M.nz / 2);
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!, im = g.createImageData(W, H), Hh = map.heights;
    for (let j = 0, p = 0; j < H; j++)
      for (let i = 0; i < W; i++, p += 4) {
        const k = Math.min(M.nz - 1, j * 2) * M.nx + Math.min(M.nx - 1, i * 2);
        let v = map.cover[k];
        if (v >= Cover.road && v !== Cover.plaza) v = map.cover[Math.max(0, k - 4)] >= Cover.road ? Cover.garden : map.cover[Math.max(0, k - 4)];
        const q = LAND[v] ?? COVER_RGB[v], s = 1 + Math.max(-0.16, Math.min(0.14, (Hh[k] - Hh[Math.min(Hh.length - 1, k + M.nx * 2 + 2)]) * -0.016));
        im.data[p] = q[0] * s;
        im.data[p + 1] = q[1] * s;
        im.data[p + 2] = q[2] * s;
        im.data[p + 3] = 255;
      }
    g.putImageData(im, 0, 0);
    this.base = c;
  }
  private style(e: Edge): [string, number, number] | null {
    if (e.cls === RC.rail) return ['#6b6660', 2.2, 1.2];
    if (e.cls <= RC.motorwayLink) return ['#c96f4a', e.width * 0.9, 2];
    if (e.cls <= RC.trunkLink) return ['#d98f4e', e.width, 1.8];
    if (e.cls <= RC.secondary) return ['#e8b04f', e.width + 1, 1.8];
    if (e.cls === RC.tertiary) return ['#f3dc8e', e.width + 1, 1.5];
    if (e.cls <= RC.living) return ['#ffffff', e.width + 0.5, 1];
    if (e.cls === RC.service) return ['#f6f4ee', Math.max(3, e.width * 0.8), 0.5];
    if (e.cls === RC.track) return ['#b49468', 2, 0.6];
    if (e.cls === RC.cycleway) return ['#6a78b8', 2, 0.8];
    if (e.cls >= RC.pedestrian) return [e.cls === RC.path ? '#a8845c' : '#d6a48c', 1.6, 0.5];
    return null;
  }
  /** Paints the area around (cx, cz) with `s` pixels per metre, north up. */
  draw(g: CanvasRenderingContext2D, w: number, hh: number, cx: number, cz: number, s: number, labels = false) {
    const M = this.map.meta, x0 = cx - w / 2 / s, z0 = cz - hh / 2 / s, x1 = cx + w / 2 / s, z1 = cz + hh / 2 / s, X = (x: number) => (x - x0) * s, Z = (z: number) => (z - z0) * s;
    g.fillStyle = '#cfd6c4';
    g.fillRect(0, 0, w, hh);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.base, X(M.x0), Z(M.z0), M.w * s * 1.0005, M.h * s * 1.0005);
    g.lineJoin = g.lineCap = 'round';
    for (const q of this.map.f.water) {
      g.fillStyle = '#96bac8';
      g.beginPath();
      for (const p of [q.o, ...q.h]) { for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[i]), Z(p[i + 1])); g.closePath(); }
      g.fill('evenodd');
    }
    g.strokeStyle = '#8bb2c4';
    for (const q of this.map.f.streams) {
      g.lineWidth = Math.max(0.8, q.w * s * 0.8);
      g.beginPath();
      for (let i = 0; i + 2 < q.p.length; i += 3) i ? g.lineTo(X(q.p[i] / 10), Z(q.p[i + 1] / 10)) : g.moveTo(X(q.p[i] / 10), Z(q.p[i + 1] / 10));
      g.stroke();
    }
    if (s > 0.28) {
      g.fillStyle = '#c4b7a4';
      g.strokeStyle = '#a39479';
      g.lineWidth = 0.6;
      g.beginPath();
      for (const id of this.idx.buildings.query(x0, z0, x1, z1)) { const p = this.map.buildings[id].poly; for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[i]), Z(p[i + 1])); g.closePath(); }
      g.fill();
      if (s > 0.7) g.stroke();
    }
    const list = this.idx.edges.query(x0, z0, x1, z1).slice().sort((a, b) => this.map.edges[b].cls - this.map.edges[a].cls);
    for (const casing of [true, false]) for (const id of list) {
      const e = this.map.edges[id], st = this.style(e);
      if (!st || (casing && (e.cls > RC.living || s < 0.09)) || (s < 0.16 && e.cls >= RC.service && e.cls !== RC.rail)) continue;
      g.strokeStyle = casing ? '#a89b86' : st[0];
      g.lineWidth = Math.max(st[2], st[1] * s) + (casing ? 1.6 : 0);
      g.setLineDash(e.cls === RC.path || e.cls === RC.track ? [4, 3] : e.cls === RC.steps ? [2, 2] : []);
      g.beginPath();
      for (let i = 0; i < e.pts.length; i += 2) i ? g.lineTo(X(e.pts[i]), Z(e.pts[i + 1])) : g.moveTo(X(e.pts[i]), Z(e.pts[i + 1]));
      g.stroke();
    }
    g.setLineDash([]);
    if (!labels) return;
    // street names along the longest visible stretch
    if (s > 0.42) {
      const seen = new Set<string>();
      g.font = `500 ${s > 1 ? 13 : 11}px Barlow, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const id of list) {
        const e = this.map.edges[id];
        if (!e.name || e.cls > RC.living || seen.has(e.name) || e.flags & EF.tunnel || e.len * s < e.name.length * 6) continue;
        let i = 0;
        while (i < e.cum.length - 2 && e.cum[i + 1] < e.len / 2) i++;
        const x = (e.pts[i * 2] + e.pts[i * 2 + 2]) / 2, z = (e.pts[i * 2 + 1] + e.pts[i * 2 + 3]) / 2;
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        seen.add(e.name);
        let a = Math.atan2(e.pts[i * 2 + 3] - e.pts[i * 2 + 1], e.pts[i * 2 + 2] - e.pts[i * 2]);
        if (a > Math.PI / 2) a -= Math.PI;
        if (a < -Math.PI / 2) a += Math.PI;
        g.save();
        g.translate(X(x), Z(z));
        g.rotate(a);
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(255,255,255,.85)';
        g.strokeText(e.name, 0, 0);
        g.fillStyle = '#4c463c';
        g.fillText(e.name, 0, 0);
        g.restore();
      }
    }
  }
}
