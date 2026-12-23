import * as THREE from 'three';
import { clamp, hash2, lerp, pick, wrapAngle } from '../core/math';
import type { WorldIndex } from '../world/index';
import { type Edge, EF, type MapData, RC } from '../world/mapdata';
import { canLeave, drivable, type Router } from '../world/router';
import type { Surfaces } from '../world/surfaces';
import { Character, randomLook } from './character';
import { PAINTS, SPECS, vehicleGeometry, type VKind } from './vehicle-models';
import { Vehicle, type VehicleSystem } from './vehicles';

interface PP { x: number; z: number; y: number; s: number; v: number; node: number }

/** A lane polyline that is extended while the agent drives along it. */
class LanePath {
  pts: PP[] = [];
  end = { node: 0, edge: null as Edge | null, dx: 0, dz: 1 };
  at(s: number, hint: { i: number }): { x: number; z: number; y: number; h: number; pitch: number } {
    const P = this.pts;
    let i = Math.min(hint.i, P.length - 2);
    while (i < P.length - 2 && P[i + 1].s <= s) i++;
    while (i > 0 && P[i].s > s) i--;
    hint.i = i;
    const a = P[i], b = P[i + 1], l = b.s - a.s || 1e-3, t = clamp((s - a.s) / l, 0, 1);
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), h: Math.atan2(b.x - a.x, b.z - a.z), pitch: Math.atan2(a.y - b.y, l) };
  }
  get len() { return this.pts.length ? this.pts[this.pts.length - 1].s : 0; }
}

export interface Obstacle { x: number; z: number; r: number; v: number; player?: boolean }

export class Agent {
  veh: Vehicle;
  path = new LanePath();
  s = 0;
  v = 0;
  hint = { i: 0 };
  off: number; // lane position 0..1
  blocked = 0;
  ignore = 0;
  stuck = 0;
  ghost = 0;
  honk = 0;
  lock = -1;
  temper = Math.random();
  rider: Character | null = null;
  heading = 0;
  bus: BusRun | null = null;
  /** lateral shift used to pass standing obstacles */
  side = 0;
  sideTo = 0;
  sideT = 0;
  constructor(kind: VKind, paint?: number) {
    this.veh = new Vehicle(kind, paint);
    this.veh.driver = 'ai';
    this.off = 0.5;
  }
}
interface BusRun { line: number; stops: number[]; dwell: number; next: number; boarded: boolean; loop: number }

export interface BusLine { name: string; stops: { id: number; s: number; name: string }[]; path: LanePath; color: number }

export class Traffic {
  group = new THREE.Group();
  agents: Agent[] = [];
  target = 24;
  /** roads are closed for an organised race */
  closed = false;
  locks = new Map<number, { a: Agent; t: number }>();
  obstacles: Obstacle[] = [];
  onHonk: ((x: number, z: number) => void) | null = null;
  /** the player's own car also claims junctions */
  player: { x: number; z: number; v: number; inCar: boolean } = { x: 0, z: 0, v: 0, inCar: false };
  lines: BusLine[] = [];
  buses: Agent[] = [];
  trains: Train[] = [];
  hour = 10;
  private spawnT = 0;

  constructor(private map: MapData, private idx: WorldIndex, private surf: Surfaces, private vs: VehicleSystem, private router: Router) {}

  // ----------------------------------------------------------------------------- lane geometry
  private laneOff(e: Edge, bike = false): number {
    if (bike) return e.cls === RC.cycleway ? 0.6 : e.width / 2 - 0.7;
    if (e.flags & (EF.oneway | EF.reverse)) return e.width > 7 ? 1.9 : 0;
    return Math.min(e.width / 4, 1.95);
  }
  private speedOf(e: Edge, a: { temper: number }, bike: boolean) {
    const lim = (e.speed || 50) / 3.6;
    if (bike) return Math.min(lim, 5 + a.temper * 1.6);
    return clamp(lim * (0.82 + a.temper * 0.2), 3.5, 34) * (e.flags & EF.unpaved ? 0.6 : 1);
  }
  /** Appends edge `e` travelled from node `from`; corners between lanes are rounded with a Bezier curve. */
  private append(path: LanePath, e: Edge, from: number, off: number, vmax: number) {
    const f = e.a === from, p = e.pts, n = p.length / 2, q: [number, number, number][] = [];
    for (let i = 0; i < n; i++) {
      const j = f ? i : n - 1 - i, x = p[j * 2], z = p[j * 2 + 1];
      const a = f ? Math.max(0, i - 1) : Math.min(n - 1, j + 1), b = f ? Math.min(n - 1, i + 1) : Math.max(0, j - 1);
      let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      q.push([x - dz * off, z + dx * off, e.deck ? e.deck[j] + 0.06 : NaN]); // right-hand side of the travel direction
    }
    const to = f ? e.b : e.a, deg = (k: number) => this.map.nodes[k].edges.length;
    const trim = (k: number) => Math.min(e.len * 0.42, deg(k) > 2 ? 2 + e.width * 0.62 : 0.8);
    const cut = (a: [number, number, number][], d: number) => { while (a.length > 2) { const l = Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]); if (l > d) break; d -= l; a.shift(); } const l = Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]) || 1, t = Math.min(0.95, d / l); a[0] = [lerp(a[0][0], a[1][0], t), lerp(a[0][1], a[1][1], t), lerp(a[0][2], a[1][2], t)]; };
    cut(q, trim(from));
    q.reverse();
    cut(q, trim(to));
    q.reverse();
    const P = path.pts, add = (x: number, z: number, yy: number, v: number, node: number) => {
      const l = P[P.length - 1], d = l ? Math.hypot(x - l.x, z - l.z) : 0;
      if (l && d < 0.25) return;
      P.push({ x, z, y: yy === yy ? yy : this.surf.ground(x, z, l ? l.y + 1 : 1e9, 0.9), s: l ? l.s + d : 0, v, node });
    };
    const d0 = [q[1][0] - q[0][0], q[1][1] - q[0][1]], l0 = Math.hypot(d0[0], d0[1]) || 1;
    d0[0] /= l0;
    d0[1] /= l0;
    if (P.length) { // corner
      const a = P[P.length - 1], ex = path.end.dx, ez = path.end.dz, den = ex * d0[1] - ez * d0[0], gx = q[0][0] - a.x, gz = q[0][1] - a.z, D = Math.hypot(gx, gz);
      let cx = a.x + gx / 2, cz = a.z + gz / 2;
      if (Math.abs(den) > 0.12) { const t = (gx * d0[1] - gz * d0[0]) / den; if (t > 0 && t < D * 2) (cx = a.x + ex * t), (cz = a.z + ez * t); }
      else if (ex * d0[0] + ez * d0[1] < -0.5) (cx += ex * D * 0.9), (cz += ez * D * 0.9);
      const turn = Math.abs(wrapAngle(Math.atan2(d0[0], d0[1]) - Math.atan2(ex, ez))), vt = Math.min(vmax, turn < 0.2 ? vmax : clamp(9.5 - turn * 3.6, 3.4, 12)), N = Math.max(2, Math.min(9, Math.round(D / 1.6)));
      for (let i = 1; i < N; i++) { const t = i / N, u = 1 - t; add(u * u * a.x + 2 * u * t * cx + t * t * q[0][0], u * u * a.z + 2 * u * t * cz + t * t * q[0][1], NaN, vt, from); }
    }
    for (let i = 0; i < q.length; i++) {
      let v = vmax;
      if (i > 0 && i < q.length - 1) { const h1 = Math.atan2(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]), h2 = Math.atan2(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]), k = Math.abs(wrapAngle(h2 - h1)), L = Math.min(Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]), Math.hypot(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1])); if (k > 0.06) v = Math.min(v, Math.max(3.4, Math.sqrt((2.6 * Math.max(3, L)) / k))); }
      if (i) { // follow the ground between far apart points
        const a = q[i - 1], b = q[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.floor(L / 7);
        for (let k = 1; k <= m; k++) { const t = k / (m + 1); add(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), vmax, -1); }
      }
      add(q[i][0], q[i][1], q[i][2], v, i === q.length - 1 ? to : -1);
    }
    const A = q[q.length - 2], B = q[q.length - 1], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    path.end = { node: to, edge: e, dx: (B[0] - A[0]) / l, dz: (B[1] - A[1]) / l };
  }
  private nextEdge(node: number, cur: Edge, dx: number, dz: number, bike: boolean): Edge | null {
    let best: Edge | null = null, bs = -1e9;
    for (const id of this.map.nodes[node].edges) {
      const e = this.map.edges[id];
      if (e === cur || !this.ok(e, bike) || !canLeave(e, node)) continue;
      const f = e.a === node, p = e.pts, k = p.length, ex = f ? p[2] - p[0] : p[k - 4] - p[k - 2], ez = f ? p[3] - p[1] : p[k - 3] - p[k - 1], l = Math.hypot(ex, ez) || 1, dot = (ex * dx + ez * dz) / l;
      if (dot < -0.8) continue;
      const other = f ? e.b : e.a, dead = this.map.nodes[other].edges.filter((q) => this.ok(this.map.edges[q], bike)).length < 2;
      const s = dot * 1.1 + Math.random() * 2.2 - Math.max(0, e.cls - 5) * 0.16 - (dead ? 3 : 0) - (e.cls >= RC.service ? 1.6 : 0) - (Math.abs(e.cls - cur.cls) > 3 ? 0.5 : 0);
      if (s > bs) (bs = s), (best = e);
    }
    return best;
  }
  private ok(e: Edge, bike: boolean) {
    if (bike) return (drivable(e) && e.cls >= RC.secondary && !(e.flags & EF.priv)) || e.cls === RC.cycleway;
    return drivable(e) && !(e.flags & (EF.unpaved | EF.priv));
  }

  // ----------------------------------------------------------------------------- spawning
  private busy(h: number) { // traffic density over the day
    return h < 5 ? 0.12 : h < 6.5 ? 0.45 : h < 9 ? 1 : h < 15 ? 0.7 : h < 18.5 ? 1 : h < 21 ? 0.6 : 0.3;
  }
  private spawn(px: number, pz: number, view: { x: number; z: number }) {
    const a = Math.random() * 6.283, d = 120 + Math.random() * 190, x = px + Math.sin(a) * d, z = pz + Math.cos(a) * d;
    const infront = (Math.sin(a) * view.x + Math.cos(a) * view.z) > 0.45;
    if (infront && d < 210) return;
    const bike = Math.random() < (this.hour > 6 && this.hour < 20 ? 0.12 : 0.02);
    const n = this.idx.nearestEdge(x, z, (e) => this.ok(e, bike) && e.cls <= (bike ? RC.cycleway : RC.living) && e.len > 18, 90);
    if (!n) return;
    if (!bike && n.e.cls === RC.residential && Math.random() < 0.45) return;
    if (this.agents.some((g) => Math.hypot(g.veh.pos.x - n.x, g.veh.pos.z - n.z) < 22)) return;
    if (Math.hypot(n.x - px, n.z - pz) < 90) return;
    const e = n.e, fwd = e.flags & EF.oneway ? true : e.flags & EF.reverse ? false : Math.random() < 0.5;
    const r = Math.random(), kind: VKind = bike ? (r < 0.6 ? 'bicycle' : 'mtb') : r < 0.33 ? 'hatch' : r < 0.6 ? 'sedan' : r < 0.77 ? 'suv' : r < 0.86 ? 'van' : r < 0.9 ? 'pickup' : r < 0.92 ? 'taxi' : r < 0.94 ? 'retro' : r < 0.955 ? 'sports' : r < 0.98 ? 'moto' : 'scooter';
    const g = new Agent(kind, kind === 'taxi' ? 0xd8b428 : pick(Math.random, PAINTS));
    const from = fwd ? e.a : e.b, off = this.laneOff(e, bike) * (e.flags & (EF.oneway | EF.reverse) && e.width > 7 && Math.random() < 0.6 ? -1 : 1);
    g.off = off;
    this.append(g.path, e, from, off, this.speedOf(e, g, bike));
    if (g.path.pts.length < 2) return g.veh.dispose();
    let along = 0, b = 1e9;
    for (const p of g.path.pts) { const q = Math.hypot(p.x - n.x, p.z - n.z); if (q < b) (b = q), (along = p.s); }
    g.s = Math.min(along, g.path.len - 1);
    g.v = this.speedOf(e, g, bike) * 0.8;
    const at = g.path.at(g.s, g.hint);
    g.veh.pos.set(at.x, at.y, at.z);
    this.dress(g);
    this.agents.push(g);
    this.group.add(g.veh.mesh);
  }
  private dress(g: Agent) {
    if (g.veh.spec.cls !== 'bike') return;
    g.rider = new Character(randomLook(Math.random), false);
    g.rider.anim = g.veh.spec.kind === 'moto' || g.veh.spec.kind === 'scooter' ? 'moto' : 'ride';
    this.group.add(g.rider.root);
  }
  private kill(g: Agent) {
    this.group.remove(g.veh.mesh);
    g.veh.dispose();
    if (g.rider) this.group.remove(g.rider.root), g.rider.dispose();
    if (g.lock >= 0 && this.locks.get(g.lock)?.a === g) this.locks.delete(g.lock);
  }
  clearNear(x: number, z: number, r: number) {
    this.agents = this.agents.filter((g) => { if (Math.hypot(g.veh.pos.x - x, g.veh.pos.z - z) > r) return true; this.kill(g); return false; });
    this.sync();
  }
  private sync() {
    this.vs.ai = [...this.agents, ...this.buses.filter((b) => b.veh.mesh.visible)].map((g) => g.veh);
  }

  // ----------------------------------------------------------------------------- driving
  /** Distance to the closest thing on the lane ahead. */
  private ahead(g: Agent, look: number, side = g.side): { d: number; v: number; o: Obstacle | null } {
    const half = g.veh.spec.L / 2, w = g.veh.spec.W / 2, h = { i: g.hint.i };
    let best = 1e9, bv = 0, bo: Obstacle | null = null;
    const me = g.veh.pos, near = this.obstacles.filter((o) => Math.abs(o.x - me.x) < look + 8 && Math.abs(o.z - me.z) < look + 8 && Math.hypot(o.x - me.x, o.z - me.z) > 0.05 && (o as any).g !== g);
    if (!near.length) return { d: best, v: 0, o: null };
    for (let d = half; d < look + half; d += 2.2) {
      const p = g.path.at(g.s + d, h);
      if (side) (p.x += Math.cos(p.h) * side), (p.z -= Math.sin(p.h) * side);
      for (const o of near) {
        if (Math.hypot(o.x - p.x, o.z - p.z) < o.r + w + 0.15) {
          best = Math.max(0, d - half - 1.1);
          bv = o.v;
          bo = o;
          return { d: best, v: bv, o: bo };
        }
      }
    }
    return { d: best, v: bv, o: bo };
  }
  private drive(g: Agent, dt: number, loop: boolean): boolean {
    const P = g.path, bike = g.veh.spec.cls === 'bike';
    if (!loop) {
      while (P.len - g.s < 90) {
        const e = this.nextEdge(P.end.node, P.end.edge!, P.end.dx, P.end.dz, bike);
        if (!e) break;
        const one = e.flags & (EF.oneway | EF.reverse), off = this.laneOff(e, bike);
        this.append(P, e, P.end.node, one && e.width > 7 && g.off < 0 ? -off : off, this.speedOf(e, g, bike));
      }
      if (P.len - g.s < 3) return false;
    }
    // speed profile: brake in time for corners
    const B = 2.6;
    let vt = 40, i = g.hint.i;
    for (let k = i; k < P.pts.length; k++) {
      const q = P.pts[k], d = Math.max(0, q.s - g.s);
      if (d > 85) break;
      vt = Math.min(vt, Math.sqrt(q.v * q.v + 2 * B * d));
    }
    vt = Math.min(vt, g.veh.spec.top * 0.92);
    const look = clamp(g.v * 2.4 + 9, 11, 65), a = this.ahead(g, look);
    let acc = clamp((vt - g.v) * 1.5, -5, bike ? 1 : 2.3);
    g.ignore = Math.max(0, g.ignore - dt);
    if (a.o && !(g.ignore > 0 && !a.o.player)) {
      const gap = a.d - 1.6, dv = g.v - a.v, sStar = 1.2 + Math.max(0, g.v * 1.1 + (g.v * dv) / (2 * Math.sqrt(2 * 2.8)));
      acc = Math.min(acc, g.sideTo && Math.abs(g.sideTo - g.side) > 0.3 && a.o.v < 0.3 && a.d > 0.7 ? clamp(1.1 - g.v, -4, 1) : gap <= 0.1 ? -9 : 2.2 * (1 - Math.pow(g.v / Math.max(1, vt), 4) - Math.pow(sStar / Math.max(0.6, gap), 2)));
      if (g.v < 0.4) {
        g.blocked += dt;
        if (a.o.player && g.blocked > 2.5 + g.temper * 4 && g.honk <= 0) (g.honk = 6), this.onHonk?.(g.veh.pos.x, g.veh.pos.z);
        const og = (a.o as { g?: Agent }).g, parked = !og || (!!og.bus && og.bus.dwell > 2);
        if (g.sideTo && Math.abs(g.sideTo - g.side) < 0.3 && g.blocked > 3) (g.sideTo = 0), (g.ignore = 2.5), (g.blocked = 0); // the pass did not work out
        else if (parked && a.o.v < 0.3 && g.blocked > 2 + g.temper * 2 && g.sideTo === 0 && !bike) {
          for (const q of [2.7, 3.4, -1.7]) if (this.ahead(g, q < 0 ? 15 : 40, q).d > (q < 0 ? 12 : 34)) { (g.sideTo = q), (g.sideT = 4.5); break; }
        }
        // two cars nose to nose or crossing: squeeze past each other. Never push into the queue in front.
        const same = og && Math.cos(og.veh.heading - g.veh.heading) > 0.4;
        if (!a.o.player && !same && g.blocked > 6 + g.temper * 4) (g.ignore = 3), (g.blocked = 0);
      }
    } else g.blocked = Math.max(0, g.blocked - dt * 2);
    g.honk -= dt;
    // junction reservation
    if (!bike) {
      for (let k = g.hint.i; k < P.pts.length; k++) {
        const q = P.pts[k], d = q.s - g.s;
        if (d > 26) break;
        if (d < 1 || q.node < 0 || q.node === g.lock) continue;
        const nd = this.map.nodes[q.node];
        if (nd.edges.length < 3) continue;
        const inc = nd.edges.reduce((m, id) => (this.ok(this.map.edges[id], false) ? m + 1 : m), 0);
        if (inc < 3) continue;
        const L = this.locks.get(q.node), pl = this.player.inCar && Math.hypot(this.player.x - nd.x, this.player.z - nd.z) < 11 && this.player.v > 1;
        if ((!L || L.a === g || L.t <= 0) && !pl) {
          if (g.lock >= 0 && this.locks.get(g.lock)?.a === g) this.locks.delete(g.lock);
          g.lock = q.node;
          this.locks.set(q.node, { a: g, t: 6 });
        } else acc = Math.min(acc, -(g.v * g.v) / (2 * Math.max(0.4, d - g.veh.spec.L / 2 - 1.2)), g.v < 0.5 ? 0 : 9);
        break;
      }
      if (g.lock >= 0) { const nd = this.map.nodes[g.lock], d = Math.hypot(nd.x - g.veh.pos.x, nd.z - g.veh.pos.z), L = this.locks.get(g.lock); if (!L || L.a !== g) g.lock = -1; else if (d > 12 && P.pts[Math.min(P.pts.length - 1, g.hint.i)].node !== g.lock) { const ahead = (nd.x - g.veh.pos.x) * Math.sin(g.veh.heading) + (nd.z - g.veh.pos.z) * Math.cos(g.veh.heading); if (ahead < 0) this.locks.delete(g.lock), (g.lock = -1); } }
    }
    // last resort against gridlock: vanish when nobody looks, otherwise pass through
    if (g.v < 0.3 && !(g.bus && g.bus.dwell > 0) && !a.o?.player) {
      g.stuck += dt;
      const dx = g.veh.pos.x - this.player.x, dz = g.veh.pos.z - this.player.z, d = Math.hypot(dx, dz), seen = d < 55 || (d < 260 && dx * this.look.x + dz * this.look.z > d * 0.45);
      if (g.stuck > 18 && !seen && !g.bus) return false;
      if (g.stuck > (seen ? 30 : 18)) (g.ghost = 5), (g.stuck = 0), (g.sideTo = 0);
    } else if (g.v > 1) g.stuck = 0;
    if ((g.ghost = Math.max(0, g.ghost - dt)) > 0 && !a.o?.player) acc = clamp(Math.min(vt, 5) - g.v, -4, 1.6);
    if (g.bus) acc = Math.min(acc, this.busStop(g, dt));
    g.v = Math.max(0, g.v + clamp(acc, -8, 3) * dt);
    g.s += g.v * dt;
    if (loop && g.s > P.len) (g.s -= P.len), (g.hint.i = 0);
    if (g.sideTo && g.v > 0.5 && (g.sideT -= dt) <= 0) g.sideTo = 0;
    if (g.side !== g.sideTo) { const st = Math.min(1.6, 0.25 + g.v * 0.5) * dt, q = g.sideTo - g.side; g.side = Math.abs(q) < st ? g.sideTo : g.side + Math.sign(q) * st; }
    // front and rear axle on the path give a natural tracking of corners
    const wb = g.veh.spec.wb / 2, f = P.at(Math.min(P.len, g.s + wb), { i: g.hint.i }), r = P.at(Math.max(0, g.s - wb), { i: Math.max(0, g.hint.i - 1) });
    P.at(g.s, g.hint);
    const h = Math.atan2(f.x - r.x, f.z - r.z), st = clamp(wrapAngle(f.h - h) * 1.3, -0.6, 0.6);
    g.veh.braking = acc < -0.9 || g.v < 0.2;
    // look a little ahead for the turn signal
    const la = P.at(Math.min(P.len, g.s + 16), { i: g.hint.i }), turn = wrapAngle(la.h - h);
    g.veh.indicator = turn > 0.5 ? 1 : turn < -0.5 ? -1 : 0;
    const sx = Math.cos(h) * g.side, sz = -Math.sin(h) * g.side;
    g.veh.follow((f.x + r.x) / 2 + sx, (f.y + r.y) / 2, (f.z + r.z) / 2 + sz, h, Math.atan2(r.y - f.y, wb * 2), g.v, st, dt, acc);
    if (g.rider) this.pose(g, dt);
    while (!loop && P.pts.length > 80 && g.hint.i > 40) P.pts.splice(0, 20), (g.hint.i -= 20);
    return true;
  }
  private pose(g: Agent, dt: number) {
    const c = g.rider!, v = g.veh;
    c.root.position.copy(v.pos);
    c.root.rotation.set(v.pitch, v.heading, v.tiltZ, 'YXZ');
    c.speed = g.v;
    c.steer = v.steer;
    c.crank = v.u.uCrank.value;
    c.update(dt);
  }

  private look = { x: 0, z: 1 };
  update(dt: number, p: THREE.Vector3, view: { x: number; z: number }, hour: number, night: number, people: Obstacle[]) {
    this.hour = hour;
    this.look = view;
    const O = (this.obstacles = people.slice());
    for (const l of [this.agents, this.buses]) for (const g of l) if (g.veh.mesh.visible) for (const [x, z, r] of g.veh.circles()) O.push({ x, z, r, v: g.v, g } as Obstacle);
    for (const v of this.vs.list) if (Math.abs(v.pos.x - p.x) < 300 && Math.abs(v.pos.z - p.z) < 300) for (const [x, z, r] of v.circles()) O.push({ x, z, r: r * 0.9, v: Math.max(0, v.v), player: this.player.inCar && Math.hypot(v.pos.x - this.player.x, v.pos.z - this.player.z) < 1.5 });
    for (const [n, l] of this.locks) if ((l.t -= dt) < -4) this.locks.delete(n);
    const lights = night > 0.25;
    let dead = false;
    this.agents = this.agents.filter((g) => {
      const d = Math.hypot(g.veh.pos.x - p.x, g.veh.pos.z - p.z);
      if (d > 360 || !this.drive(g, dt, false)) return this.kill(g), (dead = true), false;
      g.veh.lights = lights;
      if (g.rider) g.rider.root.visible = d < 170;
      return true;
    });
    this.spawnT -= dt;
    const want = this.closed ? 0 : Math.round(this.target * this.busy(hour));
    let born = false;
    if (this.agents.length < want && this.spawnT <= 0) { const n = this.agents.length; this.spawn(p.x, p.z, view); born = this.agents.length > n; this.spawnT = born ? 0.25 : 0.06; }
    for (const b of this.buses) this.runBus(b, dt, p, lights);
    if (dead || born || this.busDirty) this.sync(), (this.busDirty = false);
    for (const t of this.trains) t.update(dt, p, night);
  }
  /** Fill the streets at once, e.g. after loading or a teleport. */
  prefill(p: THREE.Vector3) {
    this.clearNear(p.x, p.z, 1e9);
    for (let i = 0; i < 260 && this.agents.length < this.target * this.busy(this.hour); i++) this.spawn(p.x, p.z, { x: 0, z: 0 });
    this.sync();
  }

  // ----------------------------------------------------------------------------- buses
  private busDirty = false;
  buildLines() {
    const colors = [0x2766a8, 0x3a8a4a];
    this.map.f.busLines.forEach(([name, stops], li) => {
      const path = new LanePath(), S: BusLine['stops'] = [], B = this.map.busStops;
      const E = stops.map((s) => this.idx.nearestEdge(B[s].x, B[s].z, (e) => drivable(e) && e.cls <= RC.living, 80));
      const full: { e: Edge; from: number }[] = [];
      for (let i = 0; i < stops.length; i++) {
        const a = E[i], b = E[(i + 1) % stops.length];
        if (!a || !b) continue;
        const start = full.length ? path_end(full[full.length - 1]) : a.e.b;
        const na = start, opts = [b.e.a, b.e.b].map((n) => ({ n, r: na === n ? [] : this.router.nodes(na, n, 'drive') })).filter((o) => o.r).sort((x, y) => len(x.r!) - len(y.r!));
        if (!opts.length) continue;
        const o = opts[0];
        for (const q of o.r!) full.push({ e: q.e, from: q.fwd ? q.e.a : q.e.b });
        if (!full.length || full[full.length - 1].e !== b.e) if (canLeave(b.e, o.n)) full.push({ e: b.e, from: o.n });
      }
      function path_end(q: { e: Edge; from: number }) { return q.e.a === q.from ? q.e.b : q.e.a; }
      function len(r: { e: Edge }[]) { return r.reduce((m, q) => m + q.e.len, 0); }
      // close the loop
      if (full.length) { const back = this.router.nodes(path_end(full[full.length - 1]), full[0].from, 'drive'); if (back) for (const q of back) full.push({ e: q.e, from: q.fwd ? q.e.a : q.e.b }); }
      let prev: Edge | null = null;
      for (const q of full) { if (q.e === prev) continue; this.append(path, q.e, q.from, this.laneOff(q.e), Math.min(12.5, this.speedOf(q.e, { temper: 0.5 }, false))); prev = q.e; }
      if (path.pts.length < 10) return;
      let last = 0;
      for (const s of stops) {
        let b = 1e9, at = -1;
        for (const q of path.pts) { if (q.s < last) continue; const d = Math.hypot(q.x - B[s].x, q.z - B[s].z) + (q.s - last) * 0.0008; if (d < b) (b = d), (at = q.s); }
        if (b > 45 || at < 0) continue;
        // buses load on the right: use the stop on that side of the street when there is a pair
        const side = (k: number) => { let q = 1e9, w = -1, sd = 0; for (let i = 1; i < path.pts.length; i++) { const p = path.pts[i]; if (Math.abs(p.s - at) > 170 || p.s < last) continue; const d = Math.hypot(p.x - B[k].x, p.z - B[k].z); if (d < q) { const o = path.pts[i - 1]; (q = d), (w = p.s), (sd = (p.x - o.x) * (B[k].z - p.z) - (p.z - o.z) * (B[k].x - p.x)); } } return { d: q, s: w, right: sd > 0 }; };
        let id = s, me = side(s);
        if (!me.right) B.forEach((o, k) => { if (k === s || Math.hypot(o.x - B[s].x, o.z - B[s].z) > 160) return; const t = side(k); if (t.right && t.d < 14 && (o.name === B[s].name || !o.name || Math.hypot(o.x - B[s].x, o.z - B[s].z) < 70)) (id = k), (me = t); });
        S.push({ id, s: me.s, name: B[s].name });
        last = me.s + 20;
      }
      if (S.length < 2) return;
      this.lines.push({ name, stops: S, path, color: colors[li % 2] });
      for (let k = 0; k < 4; k++) {
        const g = new Agent('bus', colors[li % 2]);
        g.path = path;
        g.temper = 0.4;
        g.s = (path.len * (k + hash2(li, 3) * 0.6)) / 4;
        g.bus = { line: this.lines.length - 1, stops: [], dwell: 0, next: 0, boarded: false, loop: 0 };
        g.bus.next = Math.max(0, S.findIndex((q) => q.s > g.s));
        g.veh.mesh.visible = false;
        this.buses.push(g);
        this.group.add(g.veh.mesh);
      }
    });
  }
  private busStop(g: Agent, dt: number): number {
    const b = g.bus!, S = this.lines[b.line].stops, st = S[b.next], len = g.path.len;
    if (b.dwell > 0) {
      b.dwell -= dt;
      g.veh.doorTarget = b.dwell > 1.2 ? 1 : 0;
      if (b.dwell <= 0) b.next = (b.next + 1) % S.length;
      return -9;
    }
    let d = st.s - g.s;
    if (d < -len / 2) d += len;
    if (d < -3) { b.next = (b.next + 1) % S.length; return 9; }
    if (d < 1.2 && g.v < 1.2) { b.dwell = 14; return -9; }
    return d < 60 ? (d < 0.3 ? -8 : clamp(-(g.v * g.v) / (2 * Math.max(0.5, d)) + (g.v < 2 && d > 1.5 ? 1.6 : 0), -6, d > 20 ? 9 : 1.5)) : 9;
  }
  private runBus(g: Agent, dt: number, p: THREE.Vector3, lights: boolean) {
    const svc = this.hour > 4.5 && this.hour < 23.5, q = g.path.at(g.s, g.hint), d = Math.hypot(q.x - p.x, q.z - p.z), near = g.bus!.boarded || (d < 340 && svc && !this.closed);
    if (near !== g.veh.mesh.visible) (g.veh.mesh.visible = near), (this.busDirty = true);
    g.veh.lights = lights;
    if (near) this.drive(g, dt, true);
    else { // schematic progress while nobody is watching
      const b = g.bus!, S = this.lines[b.line].stops;
      if (b.dwell > 0) { b.dwell -= dt; if (b.dwell <= 0) b.next = (b.next + 1) % S.length; return; }
      g.v = 8.5;
      g.s += g.v * dt;
      if (g.s > g.path.len) g.s -= g.path.len;
      let dd = S[b.next].s - g.s;
      if (dd < -g.path.len / 2) dd += g.path.len;
      if (dd < 0.5) b.dwell = 14;
    }
  }
  /** brings the next bus close to a stop (used when the player skips the waiting time) */
  hurry(stopId: number): boolean {
    const n = this.nextBus(stopId)[0];
    if (!n || n.g.bus!.boarded) return false;
    const L = this.lines[n.g.bus!.line], i = L.stops.findIndex((s) => s.id === stopId);
    n.g.s = (L.stops[i].s - 95 + L.path.len) % L.path.len;
    n.g.hint.i = 0;
    n.g.v = 7;
    n.g.bus!.next = i;
    n.g.bus!.dwell = 0;
    const q = L.path.at(n.g.s, n.g.hint);
    n.g.veh.follow(q.x, q.y, q.z, q.h, 0, 7, 0, 0.01, 0);
    return true;
  }
  /** minutes until the next bus of any line reaches a stop */
  nextBus(stopId: number): { line: string; min: number; g: Agent }[] {
    const out: { line: string; min: number; g: Agent }[] = [];
    for (const g of this.buses) { const L = this.lines[g.bus!.line], st = L.stops.find((s) => s.id === stopId); if (!st) continue; let d = st.s - g.s; if (d < -2) d += L.path.len; const n = L.stops.filter((s) => { let q = s.s - g.s; if (q < 0) q += L.path.len; return q < d; }).length; out.push({ line: L.name, min: (d / 9 + n * 14) / 60, g }); }
    return out.sort((a, b) => a.min - b.min);
  }
  addTrains(routes: { x: number; z: number; y: number; s: number }[][], station: { x: number; z: number }) {
    routes.forEach((r, i) => this.trains.push(new Train(i % 2 ? r.slice().reverse().map((p, _, a) => ({ ...p, s: a[0].s - p.s })) : r, station, i)));
    for (const t of this.trains) this.group.add(t.group);
  }
  get trainCount() { return this.trains.length; }
}

/** Electric multiple unit on the main line: runs through or stops at the station. */
export class Train {
  group = new THREE.Group();
  s: number;
  v = 30;
  wait = 0;
  private cars: THREE.Mesh[] = [];
  private stopS = -1;
  private hold = 0;
  private stopping = true;
  private u: { lamp: { value: number } } = { lamp: { value: 0 } };
  whistle: ((x: number, z: number) => void) | null = null;
  static geo: THREE.BufferGeometry | null = null;
  constructor(private route: { x: number; z: number; y: number; s: number }[], station: { x: number; z: number }, k: number) {
    let b = 1e9;
    for (const p of route) { const d = Math.hypot(p.x - station.x, p.z - station.z); if (d < b) (b = d), (this.stopS = p.s); }
    if (b > 120) this.stopS = -1;
    this.s = -k * 900 - 200;
    const mat = trainMaterial(this.u);
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(trainGeo(i === 0 ? 1 : i === 3 ? -1 : 0), mat); m.castShadow = true; m.rotation.order = 'YXZ'; this.cars.push(m); this.group.add(m); }
    this.stopping = k % 3 !== 2;
  }
  private at(s: number) {
    const R = this.route;
    let lo = 0, hi = R.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R[m].s <= s) lo = m; else hi = m; }
    const a = R[lo], b = R[hi], t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
  }
  update(dt: number, p: THREE.Vector3, night: number) {
    const L = 25.5, len = this.route[this.route.length - 1].s, total = L * 4;
    this.u.lamp.value = night;
    if (this.wait > 0) { this.wait -= dt; this.group.visible = false; return; }
    let want = 33;
    if (this.stopping && this.stopS > 0 && this.hold >= 0) {
      const d = this.stopS + total / 2 - this.s;
      if (d > 0) want = Math.min(want, Math.sqrt(2 * 0.8 * d) + 0.3);
      if (d < 0.6) { want = 0; this.hold += dt; if (this.hold > 26) this.hold = -1; }
    }
    this.v += clamp(want - this.v, -1.3 * dt, 0.7 * dt);
    if (want === 0) this.v = 0;
    this.s += this.v * dt;
    if (this.s > len + total) { this.s = -20; this.wait = 70 + Math.random() * 120; this.hold = 0; this.v = 30; this.stopping = Math.random() < 0.7; }
    this.group.visible = this.s > 0;
    if (!this.group.visible) return;
    this.cars.forEach((c, i) => {
      const f = this.at(this.s - i * L - 3), r = this.at(this.s - i * L - L + 3), on = this.s - i * L - L > 0 && this.s - i * L < len;
      c.visible = on && Math.hypot(f.x - p.x, f.z - p.z) < 1600;
      c.position.set((f.x + r.x) / 2, (f.y + r.y) / 2 + 0.25, (f.z + r.z) / 2);
      c.rotation.set(Math.atan2(r.y - f.y, L - 6), Math.atan2(f.x - r.x, f.z - r.z), 0);
    });
  }
  /** distance of the train nose to a point, for sound */
  get head() { const q = this.at(clamp(this.s, 0, this.route[this.route.length - 1].s)); return { x: q.x, z: q.z, y: q.y, on: this.group.visible, v: this.v }; }
  hits(x: number, z: number): boolean {
    if (!this.group.visible || this.v < 1) return false;
    return this.cars.some((c) => { if (!c.visible) return false; const dx = x - c.position.x, dz = z - c.position.z, s = Math.sin(c.rotation.y), k = Math.cos(c.rotation.y); return Math.abs(dx * s + dz * k) < 13 && Math.abs(dx * k - dz * s) < 1.7; });
  }
}
function trainGeo(cab: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], W = 1.42, L = 12.6, y0 = 0.35, H = 3.75;
  const q = (a: number[], b: number[], c: number[], d: number[], part: number, l: number) => { const n = new THREE.Vector3().subVectors(new THREE.Vector3(...(b as [number, number, number])), new THREE.Vector3(...(a as [number, number, number]))).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...(c as [number, number, number])), new THREE.Vector3(...(a as [number, number, number])))).normalize(); for (const v of [a, b, c, a, c, d]) pos.push(...v), nor.push(n.x, n.y, n.z), uv.push(part, 0); void l; };
  const nose = (z: number) => (cab && Math.sign(z) === cab ? 1.5 : 0), zf = L, zr = -L;
  for (const s of [1, -1]) {
    const A = [s * W, y0, zr], B = [s * W, y0, zf], C = [s * W, H - 0.4, zf - nose(1)], D = [s * W, H - 0.4, zr + nose(-1)];
    if (s > 0) q(B, A, D, C, 1, 0); else q(A, B, C, D, 1, 0);
    const E = [s * W * 0.72, H, zf - nose(1)], F = [s * W * 0.72, H, zr + nose(-1)];
    if (s > 0) q(C, D, F, E, 2, 0); else q(D, C, E, F, 2, 0);
  }
  q([-W * 0.72, H, zf - nose(1)], [W * 0.72, H, zf - nose(1)], [W * 0.72, H, zr + nose(-1)], [-W * 0.72, H, zr + nose(-1)], 2, 0);
  for (const s of [1, -1]) { const z = s * L, z2 = s * (L - nose(s)), a = [-W * s, y0, z], b = [W * s, y0, z], c = [W * s * 0.98, H - 0.4, z2], d = [-W * s * 0.98, H - 0.4, z2]; q(a, b, c, d, cab === s ? 3 : 4, 0); q(d, c, [W * s * 0.72, H, z2], [-W * s * 0.72, H, z2], 2, 0); }
  for (const z of [-8, 8]) for (const s of [1, -1]) { const x = s * 1.0; q([x, -0.1, z - 1.4], [x, -0.1, z + 1.4], [x, y0, z + 1.4], [x, y0, z - 1.4], 5, 0); q([x, y0, z - 1.4], [x, y0, z + 1.4], [x, -0.1, z + 1.4], [x, -0.1, z - 1.4], 5, 0); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  return g;
}
function trainMaterial(u: { lamp: { value: number } }) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.2 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLampT = u.lamp;
    sh.vertexShader = 'varying vec3 vP; varying float vK;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vK = uv.x;');
    sh.fragmentShader = 'varying vec3 vP; varying float vK; uniform float uLampT;\n' + sh.fragmentShader.replace('#include <color_fragment>', `
      float k = floor(vK + 0.5); vec3 c = vec3(0.92); float win = 0.0;
      if (k < 1.5) { c = vP.y < 1.05 ? vec3(0.05, 0.19, 0.42) : vP.y > 2.95 ? vec3(0.05, 0.19, 0.42) : vec3(0.9); float wx = fract(vP.z / 1.7), dr = step(0.86, fract((vP.z + 3.0) / 8.4)); if (vP.y > 1.55 && vP.y < 2.6 && wx > 0.1 && wx < 0.9) { c = vec3(0.05, 0.08, 0.1); win = 1.0; } if (dr > 0.5 && vP.y > 0.6 && vP.y < 2.75) { c = vP.y > 1.5 && win > 0.5 ? c : vec3(0.82, 0.66, 0.12); } }
      else if (k < 2.5) c = vec3(0.45, 0.47, 0.5);
      else if (k < 3.5) { c = vP.y < 1.3 ? vec3(0.82, 0.62, 0.1) : vP.y > 1.75 && vP.y < 3.1 ? vec3(0.04, 0.06, 0.08) : vec3(0.9); if (abs(abs(vP.x) - 0.95) < 0.16 && abs(vP.y - 1.0) < 0.1) { c = vec3(1.0); win = 2.0; } }
      else if (k < 4.5) c = vec3(0.2); else c = vec3(0.08);
      diffuseColor.rgb = c;`).replace('#include <emissivemap_fragment>', 'if (win > 1.5) totalEmissiveRadiance += vec3(1.0, 0.95, 0.8) * (0.4 + uLampT * 2.0); else if (win > 0.5) totalEmissiveRadiance += vec3(1.0, 0.86, 0.6) * uLampT * 0.8;');
  };
  return m;
}
export { SPECS, vehicleGeometry };
