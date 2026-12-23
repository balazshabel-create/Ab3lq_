import type { Traffic } from '../entities/traffic';
import type { Game } from './game';
import type { Act } from './interact';

type Bus = Traffic['buses'][number];
/** Riding the town buses as a passenger. */
export class Transit {
  bus: Bus | null = null;
  private wasNext = -1;
  constructor(private g: Game) {}
  get riding() { return !!this.bus; }
  private line() { return this.g.traffic.lines[this.bus!.bus!.line]; }
  board(b: Bus) {
    const g = this.g;
    if (!g.life.spend(250, 'Bus ticket')) return;
    this.bus = b;
    b.bus!.boarded = true;
    b.bus!.dwell = Math.min(b.bus!.dwell, 2.5);
    g.player.mode = 'ride';
    g.player.ch.root.visible = false;
    g.companion = null;
    this.wasNext = -1;
    g.life.stat('bus');
    g.hud.toast(`${this.line().name}. Ring the bell with E to get off at a stop.`, 'info');
  }
  off() {
    const b = this.bus!, g = this.g, [x, z] = b.veh.local(-(b.veh.spec.W / 2 + 1), b.veh.spec.L / 2 - 1);
    b.bus!.boarded = false;
    this.bus = null;
    g.player.mode = 'foot';
    g.player.ch.root.visible = true;
    g.player.teleport(x, z, g.surf.ground(x, z, b.veh.pos.y, 0.9), b.veh.heading - Math.PI / 2);
    g.events.emit('busoff', null);
  }
  acts(): Act[] {
    const b = this.bus!, L = this.line(), at = b.bus!.dwell > 0;
    return at ? [{ key: 'E', d: 0, label: 'Get off here', sub: L.stops[b.bus!.next].name, run: () => this.off() }] : [{ key: 'E', d: 0, label: `Next stop: ${L.stops[b.bus!.next].name}`, sub: 'hold tight', run: () => this.g.audio?.ui('bell') }];
  }
  update() {
    const b = this.bus;
    if (!b) return;
    const p = this.g.player;
    p.pos.copy(b.veh.pos);
    p.heading = b.veh.heading;
    p.speed = b.v;
    if (b.bus!.next !== this.wasNext) { this.wasNext = b.bus!.next; this.g.hud.toast(`Következő megálló: ${this.line().stops[this.wasNext].name}`, 'info', 5000); }
  }
}
