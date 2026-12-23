import type { WorldIndex } from './index';
import { type Edge, EF, type MapData, RC } from './mapdata';

/** `w` is how far beside the centre line a pedestrian walks */
export interface RoutePoint { x: number; z: number; name: string; w: number }
export type Mode = 'drive' | 'walk';

export const drivable = (e: Edge) => !!(e.flags & EF.drive) && e.cls <= RC.track && !(e.flags & EF.tunnel);
export const walkable = (e: Edge) => e.cls !== RC.rail && e.cls > RC.trunkLink && !(e.flags & EF.tunnel);

/** Shifts a route from the centre line to the pavement on one side (1 = right, -1 = left). */
export function pavement(r: RoutePoint[], side: number): { x: number; z: number }[] {
  return r.map((p, i) => {
    const a = r[Math.max(0, i - 1)], b = r[Math.min(r.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return { x: p.x - (dz / l) * p.w * side, z: p.z + (dx / l) * p.w * side };
  });
}

/** Allowed to travel from node `n` along `e`? */
export function canLeave(e: Edge, n: number) {
  if (e.flags & EF.oneway) return e.a === n && !(e.flags & EF.reverse);
  if (e.flags & EF.reverse) return e.b === n;
  return true;
}

/** A* over the real street network; used by GPS, buses, taxi fares and residents. */
export class Router {
  private g: Float64Array;
  private from: Int32Array;
  private stamp: Int32Array;
  private tick = 0;
  constructor(readonly map: MapData, private idx: WorldIndex) {
    this.g = new Float64Array(map.nodes.length);
    this.from = new Int32Array(map.nodes.length);
    this.stamp = new Int32Array(map.nodes.length);
  }
  private islands: Partial<Record<Mode, { of: Int32Array; main: number }>> = {};
  /** which connected part of the network a node belongs to; platforms and yards can be islands */
  private island(m: Mode) {
    const have = this.islands[m];
    if (have) return have;
    const { nodes: N, edges: E } = this.map, ok = m === 'drive' ? drivable : walkable, of = new Int32Array(N.length).fill(-1);
    let c = 0, main = 0, most = 0;
    for (let i = 0; i < N.length; i++) {
      if (of[i] >= 0) continue;
      const q = [i];
      let n = 0;
      of[i] = c;
      while (q.length) { const a = q.pop()!; n++; for (const k of N[a].edges) { const e = E[k]; if (!ok(e)) continue; const b = e.a === a ? e.b : e.a; if (of[b] < 0) (of[b] = c), q.push(b); } }
      if (n > most) (most = n), (main = c);
      c++;
    }
    return (this.islands[m] = { of, main });
  }
  private cost(e: Edge, m: Mode) {
    if (m === 'drive') return (e.len / Math.max(3, e.speed / 3.6)) * (e.cls >= RC.service ? 1.6 : 1) * (e.flags & EF.unpaved ? 2.2 : 1) * (e.flags & EF.priv ? 4 : 1);
    return e.len * (e.cls <= RC.secondary ? 1.7 : e.cls <= RC.tertiary ? 1.25 : e.cls === RC.track ? 1.15 : 1);
  }
  /** node path as a list of edges with direction */
  nodes(a: number, b: number, mode: Mode): { e: Edge; fwd: boolean }[] | null {
    const N = this.map.nodes, E = this.map.edges, t = ++this.tick, ok = mode === 'drive' ? drivable : walkable, tx = N[b].x, tz = N[b].z, vmax = mode === 'drive' ? 36 : 1;
    const heap: [number, number][] = [], push = (f: number, n: number) => { let i = heap.push([f, n]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const r = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return r; };
    const h = (n: number) => Math.hypot(N[n].x - tx, N[n].z - tz) / vmax;
    this.g[a] = 0;
    this.stamp[a] = t;
    this.from[a] = -1;
    push(h(a), a);
    const done = new Set<number>();
    while (heap.length) {
      const [, n] = pop();
      if (n === b) break;
      if (done.has(n)) continue;
      done.add(n);
      for (const id of N[n].edges) {
        const e = E[id];
        if (!ok(e) || (mode === 'drive' && !canLeave(e, n))) continue;
        const m = e.a === n ? e.b : e.a, c = this.g[n] + this.cost(e, mode);
        if (this.stamp[m] === t && this.g[m] <= c) continue;
        this.stamp[m] = t;
        this.g[m] = c;
        this.from[m] = id;
        push(c + h(m), m);
      }
    }
    if (this.stamp[b] !== t) return null;
    const out: { e: Edge; fwd: boolean }[] = [];
    for (let n = b, i = 0; n !== a && i < 4000; i++) { const e = E[this.from[n]], fwd = e.b === n && !(e.a === n); out.push({ e, fwd: fwd || (e.a === e.b) }); n = fwd ? e.a : e.b; }
    return out.reverse();
  }

  /** Full polyline between two world positions. */
  route(ax: number, az: number, bx: number, bz: number, mode: Mode): RoutePoint[] | null {
    const ok = mode === 'drive' ? drivable : walkable, { of, main } = this.island(mode);
    let A = this.idx.nearestEdge(ax, az, ok, 900), B = this.idx.nearestEdge(bx, bz, ok, 900);
    if (!A || !B) return null;
    if (of[A.e.a] !== of[B.e.a]) { // step over to the main network from an isolated path
      const net = (e: Edge) => ok(e) && of[e.a] === main;
      A = this.idx.nearestEdge(ax, az, net, 900);
      B = this.idx.nearestEdge(bx, bz, net, 900);
      if (!A || !B) return null;
    }
    const W = (e: Edge) => (e.deck ? Math.min(0.8, e.width / 4) : e.cls <= RC.living ? e.width / 2 + 0.85 : e.cls === RC.service ? e.width / 2 - 0.3 : 0.45), P = (e: Edge, i: number) => ({ x: e.pts[i * 2], z: e.pts[i * 2 + 1], name: e.name, w: W(e) });
    if (A.e === B.e) {
      const o: RoutePoint[] = [{ x: A.x, z: A.z, name: A.e.name, w: W(A.e) }], f = A.i + A.t < B.i + B.t;
      if (f) for (let i = A.i + 1; i <= B.i; i++) o.push(P(A.e, i)); else for (let i = A.i; i > B.i; i--) o.push(P(A.e, i));
      o.push({ x: B.x, z: B.z, name: B.e.name, w: W(B.e) });
      return o;
    }
    let best: RoutePoint[] | null = null, bl = 1e12;
    for (const na of [A.e.a, A.e.b]) for (const nb of [B.e.a, B.e.b]) {
      if (mode === 'drive' && ((A.e.flags & EF.oneway && na === A.e.a) || (B.e.flags & EF.oneway && nb === B.e.b))) continue;
      const mid = na === nb ? [] : this.nodes(na, nb, mode);
      if (!mid) continue;
      const o: RoutePoint[] = [{ x: A.x, z: A.z, name: A.e.name, w: W(A.e) }];
      if (na === A.e.b) for (let i = A.i + 1; i < A.e.pts.length / 2; i++) o.push(P(A.e, i)); else for (let i = A.i; i >= 0; i--) o.push(P(A.e, i));
      for (const { e, fwd } of mid) { const n = e.pts.length / 2; for (let i = 1; i < n; i++) o.push(P(e, fwd ? i : n - 1 - i)); }
      if (nb === B.e.a) for (let i = 1; i <= B.i; i++) o.push(P(B.e, i)); else for (let i = B.e.pts.length / 2 - 2; i > B.i; i--) o.push(P(B.e, i));
      o.push({ x: B.x, z: B.z, name: B.e.name, w: W(B.e) });
      let l = 0;
      for (let i = 1; i < o.length; i++) l += Math.hypot(o[i].x - o[i - 1].x, o[i].z - o[i - 1].z);
      if (l < bl) (bl = l), (best = o);
    }
    return best;
  }
}
export const routeLength = (r: { x: number; z: number }[]) => { let l = 0; for (let i = 1; i < r.length; i++) l += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); return l; };
