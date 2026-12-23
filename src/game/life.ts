import { clamp } from '../core/math';
import type { Game } from './game';
import { ITEMS } from './items';
import type { Rel } from './state';

/** Money, inventory, relationships and the three gentle needs. */
export class Life {
  private warned = { hunger: 0, energy: 0 };
  log: { t: string; n: number; why: string }[] = [];
  constructor(private g: Game) {}
  private get S() { return this.g.S; }

  earn(n: number, why: string, quiet = false) {
    n = Math.round(n);
    if (n <= 0) return;
    this.S.money += n;
    this.stat('earned', n);
    this.book(n, why);
    if (!quiet) this.g.hud.toast(`+${this.g.fmt(n)}  ${why}`, 'good');
    this.g.audio?.ui('cash');
  }
  /** Pays when there is enough money; `force` may push the balance below zero (fines, recovery). */
  spend(n: number, why: string, force = false): boolean {
    n = Math.round(n);
    if (this.S.money < n && !force) { this.g.hud.toast(`You need ${this.g.fmt(n - this.S.money)} more for this.`, 'warn'); this.g.audio?.ui('no'); return false; }
    this.S.money -= n;
    this.stat('spent', n);
    this.book(-n, why);
    if (n) this.g.audio?.ui('cash');
    return true;
  }
  private book(n: number, why: string) { this.log.unshift({ t: `Day ${this.S.day}, ${this.g.clock()}`, n, why }); this.log.length = Math.min(this.log.length, 40); }
  stat(k: string, n = 1) { this.S.stats[k] = (this.S.stats[k] ?? 0) + n; this.g.events.emit('stat', k); }

  count(id: string) { return this.S.inv[id] ?? 0; }
  give(id: string, n = 1, quiet = false) {
    this.S.inv[id] = this.count(id) + n;
    if (!quiet) this.g.hud.toast(`${ITEMS[id].icon}  ${ITEMS[id].name}${n > 1 ? ` × ${n}` : ''}`, 'info');
    this.g.events.emit('item', id);
  }
  take(id: string, n = 1): boolean {
    if (this.count(id) < n) return false;
    this.S.inv[id] -= n;
    if (this.S.inv[id] <= 0) delete this.S.inv[id];
    return true;
  }
  /** Eat or drink one item (from the inventory unless it was just served). */
  consume(id: string, served = false): boolean {
    const d = ITEMS[id];
    if (!d || (!served && !this.take(id))) return false;
    this.feel(d.hunger ?? 0, d.energy ?? 0, d.comfort ?? 0);
    if (this.g.player.mode === 'foot' || this.g.player.mode === 'interior') this.g.player.ch.play('eat', 1.6);
    this.g.audio?.ui('eat');
    this.stat('meals');
    this.g.events.emit('eat', id);
    return true;
  }
  feel(h: number, e: number, c: number) {
    const S = this.S;
    S.hunger = clamp(S.hunger + h, 0, 1);
    S.energy = clamp(S.energy + e, 0, 1);
    S.comfort = clamp(S.comfort + c, 0, 1);
  }
  rel(id: string): Rel { return (this.S.rel[id] ??= { v: 0, met: 0, last: 0, gift: 0 }); }
  relOf(id: string) { return this.S.rel[id]?.v ?? 0; }
  befriend(id: string, n: number) {
    const r = this.rel(id), b = r.v, bonus = n > 0 && this.S.comfort > 0.7 ? 1.15 : 1;
    r.v = clamp(r.v + n * bonus, -50, 100);
    const p = this.g.town.byId.get(id);
    for (const [lvl, txt] of [[12, 'is now an acquaintance'], [40, 'is now your friend'], [75, 'is now a close friend']] as [number, string][]) if (b < lvl && r.v >= lvl && p) { this.g.hud.toast(`${p.name} ${txt}.`, 'good'); this.stat(`rel${lvl}`); }
  }
  /** friends give a discount in their shop */
  discount(id?: string) { const v = id ? this.relOf(id) : 0; return v >= 75 ? 0.85 : v >= 40 ? 0.92 : 1; }

  update(hours: number, moving: number) {
    if (!this.g.settings.needs || hours <= 0) return;
    const S = this.S, boots = this.count('bakancs') ? 0.6 : 1;
    this.feel(-0.042 * hours, -0.034 * hours - moving * hours * 0.05 * boots, -0.022 * hours * (this.g.wx.rain > 0.4 && this.g.player.mode === 'foot' ? 3 : 1));
    this.g.player.energyFactor = 0.45 + 0.55 * Math.min(1, Math.min(S.energy, S.hunger) * 3);
    for (const k of ['hunger', 'energy'] as const) {
      this.warned[k] -= hours;
      if (S[k] < 0.18 && this.warned[k] <= 0) { this.warned[k] = 5; this.g.hud.toast(k === 'hunger' ? 'You are getting hungry. A bakery, shop or restaurant will help.' : 'You are tired. Coffee, a rest or a bed will help.', 'warn'); }
    }
  }
}
