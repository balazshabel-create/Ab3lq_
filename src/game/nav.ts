import { segDist2, wrapAngle } from '../core/math';
import { routeLength, type RoutePoint } from '../world/router';
import type { Game } from './game';

/** GPS: keeps a route from the player to the chosen target over real streets. */
export class Nav {
  target: { x: number; z: number; label: string; auto?: boolean } | null = null;
  route: RoutePoint[] | null = null;
  info: { turn: number; dist: number; street: string; total: number } | null = null;
  private t = 0;
  private mode: 'walk' | 'drive' = 'walk';
  constructor(private g: Game) {}
  set(x: number, z: number, label: string, auto = false) {
    this.target = { x, z, label, auto };
    this.route = null;
    this.t = 0;
    if (!auto) this.g.hud.toast(`Route set: ${label}`, 'info', 2600);
  }
  clear() { this.target = null; this.route = null; this.info = null; }
  update(dt: number) {
    const T = this.target;
    if (!T) return;
    const p = this.g.worldPos(), car = this.g.driving.phase === 'driving' && this.g.driving.v!.spec.cls !== 'bike', mode = car ? 'drive' : 'walk', d = Math.hypot(T.x - p.x, T.z - p.z);
    if (d < (car ? 16 : 6) && !T.auto) { this.g.hud.toast(`You have arrived: ${T.label}`, 'good'); this.clear(); return; }
    this.t -= dt;
    if (!this.route || mode !== this.mode || this.t <= 0) {
      const off = this.route ? this.distance(p.x, p.z) : 1e9;
      if (off > (car ? 28 : 18) || mode !== this.mode) this.route = this.g.router.route(p.x, p.z, T.x, T.z, mode);
      this.mode = mode;
      this.t = 1;
    }
    const R = this.route;
    if (!R || R.length < 2) { this.info = null; return; }
    // drop the part that has been travelled
    let bi = 0, bd = 1e12, bt = 0;
    for (let i = 0; i < Math.min(R.length - 1, 40); i++) { const [q, t] = segDist2(p.x, p.z, R[i].x, R[i].z, R[i + 1].x, R[i + 1].z); if (q < bd) (bd = q), (bi = i), (bt = t); }
    if (bi > 0) R.splice(0, bi);
    const a = R[0], b = R[1];
    if (!b) return;
    if (bt > 0) R[0] = { ...a, x: a.x + (b.x - a.x) * bt, z: a.z + (b.z - a.z) * bt };
    let s = 0;
    const total = routeLength(R);
    this.info = { turn: 0, dist: total, street: T.label, total };
    for (let i = 1; i < R.length - 1; i++) {
      s += Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z);
      const k = wrapAngle(Math.atan2(R[i + 1].x - R[i].x, R[i + 1].z - R[i].z) - Math.atan2(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z));
      if (Math.abs(k) > 0.6 && (R[i + 1].name !== R[i].name || Math.abs(k) > 1)) { this.info = { turn: k, dist: s, street: R[i + 1].name || 'the path', total }; break; }
    }
  }
  private distance(x: number, z: number) { let b = 1e12; const R = this.route!; for (let i = 0; i < Math.min(R.length - 1, 30); i++) b = Math.min(b, segDist2(x, z, R[i].x, R[i].z, R[i + 1].x, R[i + 1].z)[0]); return Math.sqrt(b); }
}
