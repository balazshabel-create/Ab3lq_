import type { Person } from '../npc/people';
import type { Node_, Option } from '../ui/dialog';
import type { Place } from '../world/places';
import type { Game } from './game';

/** Counters that do more than sell things. Returns true when the visit is handled here. */
export function serve(g: Game, pl: Place, clerk: Person): boolean {
  switch (pl.cat) {
    case 'cardealer': g.garage.showroom(pl, false); return true;
    case 'bikes': g.garage.showroom(pl, true); return true;
    case 'beauty': g.panels.hair(clerk); return true;
    case 'bank': g.panels.atm(); return true;
    default: return false;
  }
}
/** Lines a clerk adds to the conversation because of where they work. */
export function serviceOptions(g: Game, pl: Place, menu: (t: string) => Node_): Option[] {
  const L = g.life, S = g.S, close = (fn: () => void) => { g.later(0.05, fn); return null; };
  switch (pl.cat) {
    case 'hotel': return [{ label: 'A room for the night, please', sub: g.fmt(9000), run: () => { if (!L.spend(9000, `Room at ${pl.name}`)) return menu('I am sorry, the rooms have to be paid in advance.'); return close(() => { const h = S.hour >= 7 ? 31 - S.hour : 7 - S.hour; g.routine('Good night', h, () => { L.feel(-0.1, 1, 0.4); if (S.hunger < 0.3) S.hunger = 0.3; L.stat('slept'); g.events.emit('slept', h); g.hud.banner('Jó reggelt!', 'You slept well. Breakfast was included.', 'z'); S.hunger = Math.min(1, S.hunger + 0.5); }); }); } }];
    case 'doctor': return [{ label: 'I feel worn out', sub: g.fmt(6000), run: () => { if (!L.spend(6000, 'Doctor’s visit')) return menu('We can settle that another time. Drink some water, at least.'); return close(() => g.routine('Deep breath in… and out…', 0.5, () => { L.feel(0.15, 0.6, 0.2); g.hud.toast('A vitamin drip and good advice. You feel much better.', 'good'); })); } }];
    case 'stable': return [{ label: 'I would like a riding lesson', sub: g.fmt(7500), run: () => { if (!L.spend(7500, 'Riding lesson')) return menu('The horses do not mind, but the farrier wants to be paid.'); return close(() => g.routine('Heels down, eyes up. The horse knows the way through the fields…', 1.2, () => { L.feel(-0.08, -0.1, 0.55); L.stat('riding'); S.stats.fitness = Math.min(100, (S.stats.fitness ?? 0) + 2); g.hud.toast(`Riding lesson ${S.stats.riding} finished. ${S.stats.riding > 4 ? 'You are ready to jump.' : 'You stayed on!'}`, 'good', 6000); })); } }];
    case 'townhall': return [{ label: 'Which homes are on offer?', run: () => close(() => g.menus.homes()) }, { label: 'What is on this week?', run: () => close(() => g.menus.journal('events')) }];
    case 'garage': return [{ label: 'Can you look at my car?', run: () => { const v = g.vehicles.list.filter((q) => q.owner === 'player').sort((a, b) => Math.hypot(a.pos.x - pl.x, a.pos.z - pl.z) - Math.hypot(b.pos.x - pl.x, b.pos.z - pl.z))[0]; if (!v || Math.hypot(v.pos.x - pl.x, v.pos.z - pl.z) > 60) return menu('Bring your own vehicle to the front of the workshop and we will see.'); return close(() => g.garage.workshop(v, pl)); } }];
    case 'culture': return g.happen.live('concert') ? [{ label: 'Is there a concert tonight?', run: () => menu('Yes! You can buy a ticket at the front door.') }] : [];
    default: return [];
  }
}
