import { CLOTH, HAIRS, type Look, PANTS, SHOES, SKINS } from '../entities/character';
import type { Game } from '../game/game';
import { FISH_PRICE, ITEMS, STOCK } from '../game/items';
import type { Person } from '../npc/people';
import { CAT_EN, type Place } from '../world/places';
import { clear, h, huf } from './dom';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const TOPS = ['T-shirt', 'Pullover', 'Shirt with collar'], BOTTOMS = ['Trousers', 'Shorts', 'Skirt'], HAIR = ['Short', 'Long', 'Ponytail', 'Bald', 'Bun'];
const TOP_PRICE = [4900, 9900, 12900], BOT_PRICE = [12900, 7900, 9900];
type Piece = 'top' | 'bottom' | 'shoes' | 'hat' | 'glasses' | 'bag';
export const pieceKeys = (l: Look): Record<Piece, string> => ({ top: `top|${l.topStyle}|${l.top}`, bottom: `bottom|${l.bottomStyle}|${l.bottom}`, shoes: `shoes|${l.shoes}`, hat: `hat|${l.hat}|${l.hat ? l.accent : 0}`, glasses: `glasses|${l.glasses ? 1 : 0}`, bag: `bag|${l.bag ? 1 : 0}` });
const piecePrice = (p: Piece, l: Look) => (p === 'top' ? TOP_PRICE[l.topStyle] : p === 'bottom' ? BOT_PRICE[l.bottomStyle] : p === 'shoes' ? 15900 : p === 'hat' ? (l.hat ? 4900 : 0) : p === 'glasses' ? (l.glasses ? 11900 : 0) : l.bag ? 13900 : 0);

/** Full-screen sheets. The simulation pauses while one is open. */
export class Panels {
  open: string | null = null;
  private scrim: HTMLElement | null = null;
  private onClose: (() => void) | null = null;
  constructor(readonly g: Game, private parent: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.open || (e.target as HTMLElement).tagName === 'INPUT') return;
      const key = { map: 'KeyM', inventory: 'KeyI', journal: 'KeyJ', garage: 'KeyB' }[this.open as 'map'];
      if ((e.code === 'Escape' && this.closable) || e.code === key || (this.open === 'inventory' && e.code === 'Tab')) (e.preventDefault(), e.stopImmediatePropagation(), this.close());
    }, true);
  }
  private closable = true;
  /** Shows a sheet; returns its content element. */
  sheet(id: string, title: string, o: { small?: boolean; head?: (Node | string)[]; onClose?: () => void; closable?: boolean; bare?: boolean; side?: boolean } = {}): HTMLElement {
    this.close(true);
    this.open = id;
    this.closable = o.closable !== false;
    this.onClose = o.onClose ?? null;
    const cnt = h(o.bare ? 'div' : 'div.cnt');
    const s = h(`div.sheet${o.small ? '.small' : ''}`, { role: 'dialog', 'aria-label': title }, h('header', null, h('h2', null, title), ...(o.head ?? []), h('span.sp'), this.g.inMenu ? null : h('span.bal', null, huf(this.g.S.money)), this.closable ? h('button.x', { onclick: () => this.close() }, h('kbd', null, 'Esc'), 'Close') : null), cnt);
    this.scrim = h(`div.scrim${o.side ? '.side' : ''}`, { onclick: (e: MouseEvent) => { if (e.target === this.scrim && this.closable) this.close(); } }, s);
    this.parent.append(this.scrim);
    this.g.pause(true);
    return cnt;
  }
  balance() { const b = this.scrim?.querySelector('.bal'); if (b) b.textContent = huf(this.g.S.money); }
  close(silent = false) {
    if (!this.open) return;
    this.open = null;
    this.scrim?.remove();
    this.scrim = null;
    const f = this.onClose;
    this.onClose = null;
    f?.();
    if (!silent) this.g.pause(false);
  }
  tabs(names: string[], cur: number, pick: (i: number) => void) { return h('div.tabs', { role: 'tablist' }, names.map((n, i) => h(`button${i === cur ? '.on' : ''}` as 'button', { role: 'tab', 'aria-selected': i === cur ? 'true' : 'false', onclick: () => pick(i) }, n))); }
  row(icon: string, title: string, text: string, right: string, ...btn: (Node | null)[]) { return h('div.row', null, h('div.ic', null, icon), h('div', null, h('h5', null, title), h('p', null, text)), h('div.pr', null, right), h('div', { style: { display: 'flex', gap: '6px' } }, ...btn)); }
  effect(id: string) { const d = ITEMS[id], p = (n?: number, t = '') => (n ? `${t} +${Math.round(n * 100)}` : ''); return [d.desc, [p(d.hunger, 'food'), p(d.energy, 'energy'), p(d.comfort, 'comfort')].filter(Boolean).join(', ')].filter(Boolean).join(' '); }

  // ------------------------------------------------------------------------------ shops
  shop(pl: Place, clerk: Person | null) {
    const g = this.g, L = g.life, eatIn = ['cafe', 'restaurant', 'pub', 'fastfood', 'bakery'].includes(pl.cat), disc = L.discount(clerk?.id), draw = () => {
      const c = this.sheet('shop', pl.name, { head: [h('span', { style: { color: 'var(--mut)' } }, `${CAT_EN[pl.cat]}${clerk ? `, served by ${clerk.name}` : ''}${disc < 1 ? `. Friends pay ${Math.round((1 - disc) * 100)}% less` : ''}`)] });
      const rows = h('div.rows');
      for (const id of STOCK[pl.cat] ?? []) {
        const d = ITEMS[id], price = Math.round((d.price * disc) / 10) * 10, buy = (use: boolean) => { if (!L.spend(price, d.name)) return; g.events.emit('buy', { id, place: pl }); if (use) (this.close(), L.consume(id, true), g.hud.toast(`${d.icon}  ${d.name}`, 'info', 1800)); else (L.give(id, 1, true), this.balance(), draw()); };
        rows.append(this.row(d.icon, d.name, this.effect(id), huf(price), h('button.btn', { onclick: () => buy(false) }, L.count(id) ? `Buy (have ${L.count(id)})` : 'Buy'), eatIn && (d.kind === 'food' || d.kind === 'drink') ? h('button.btn.sec', { onclick: () => buy(true) }, 'Have it here') : null));
      }
      const sell = Object.keys(FISH_PRICE).filter((i) => L.count(i));
      if (sell.length && ['restaurant', 'grocery', 'pub'].includes(pl.cat)) { rows.append(h('h5', { style: { font: '600 20px var(--cond)', margin: '22px 0 4px' } }, 'They would buy from you')); for (const id of sell) { const v = FISH_PRICE[id]; rows.append(this.row(ITEMS[id].icon, `${ITEMS[id].name} × ${L.count(id)}`, ITEMS[id].desc, huf(v), h('button.btn.go', { onclick: () => { const n = L.count(id); L.take(id, n); L.earn(v * n, `Sold ${ITEMS[id].name.toLowerCase()}`); draw(); } }, 'Sell all'))); } }
      c.append(rows);
    };
    draw();
  }

  /** market stalls and other counters without a building */
  stall(title: string, ids: string[]) {
    const g = this.g, L = g.life, c = this.sheet('stall', title, { small: true });
    for (const id of ids) { const d = ITEMS[id]; c.append(this.row(d.icon, d.name, this.effect(id), huf(d.price), h('button.btn', { onclick: () => { if (L.spend(d.price, d.name)) (L.give(id, 1, true), this.balance(), this.stall(title, ids)); } }, L.count(id) ? `Buy (have ${L.count(id)})` : 'Buy'))); }
  }
  journal(tab?: 'missions' | 'work' | 'events' | 'people' | 'album' | 'you') { this.g.menus.journal(tab); }

  // ------------------------------------------------------------------------------ clothes and looks
  /** shop = buy pieces, otherwise combine what you own; creator = everything is free */
  wardrobe(shop: boolean, clerk?: Person | null, creator?: { done: (name: string) => void; name: string }) {
    const g = this.g, S = g.S, before: Look = { ...S.look }, l: Look = { ...S.look };
    for (const k of Object.values(pieceKeys(before))) if (!S.clothes.includes(k)) S.clothes.push(k);
    g.preview = true;
    let name = creator?.name ?? S.name, saved = false;
    const c = this.sheet('wardrobe', creator ? 'Who are you?' : shop ? 'Clothes' : 'Wardrobe', { side: true, closable: !creator, onClose: () => { g.preview = false; if (!saved) g.player.ch.setLook(before); } });
    const cost = () => { const a = pieceKeys(l), b = S.clothes; return (Object.keys(a) as Piece[]).reduce((n, k) => n + (b.includes(a[k]) ? 0 : piecePrice(k, l)), 0) * g.life.discount(clerk?.id); };
    const up = () => { g.player.ch.setLook({ ...l }); draw(); };
    const sw = (cols: number[], get: number, set: (v: number) => void, ok: (v: number) => boolean = () => true) => h('div.sw', null, cols.filter(ok).map((q) => h(`button${q === get ? '.on' : ''}` as 'button', { style: { background: hex(q) }, 'aria-label': `Colour ${hex(q)}`, onclick: () => { set(q); up(); } })));
    const op = (names: string[], get: number, set: (v: number) => void, ok: (v: number) => boolean = () => true) => h('div.opt', null, names.map((n, i) => (ok(i) ? h(`button${i === get ? '.on' : ''}` as 'button', { onclick: () => { set(i); up(); } }, n) : null)));
    const f = (t: string, ...k: Node[]) => h('div.fld', null, h('div.lab', null, t), ...k.flatMap((q, i) => (i ? [h('div', { style: { height: '8px' } }), q] : [q])));
    const all = shop || !!creator, own = (p: string) => S.clothes.some((q) => q.startsWith(p));
    const draw = () => {
      const top = c.scrollTop;
      clear(c);
      if (creator) c.append(h('div.fld', null, h('div.lab', null, 'Name'), h('input', { type: 'text', maxlength: '18', value: name, 'aria-label': 'Name', oninput: (e: Event) => (name = (e.target as HTMLInputElement).value) })), f('Body', op(['Man', 'Woman'], l.female ? 1 : 0, (v) => { l.female = !!v; if (v) l.beard = false; l.height = v ? 1.68 : 1.79; }), op(['Slim', 'Regular', 'Broad'], l.build < 0.97 ? 0 : l.build < 1.06 ? 1 : 2, (v) => (l.build = [0.92, 1, 1.13][v]))), f('Skin', sw(SKINS, l.skin, (v) => (l.skin = v))));
      if (creator || !shop) { if (creator) c.append(f('Hair', op(HAIR, l.hairStyle, (v) => (l.hairStyle = v)), sw(HAIRS, l.hair, (v) => (l.hair = v)), op(['Clean shaven', 'Beard'], l.beard ? 1 : 0, (v) => (l.beard = !!v), () => !l.female))); }
      c.append(f(all ? 'Top' : 'Tops you own', op(TOPS, l.topStyle, (v) => { l.topStyle = v; if (!all && !own(`top|${v}|${l.top}`)) l.top = +S.clothes.find((q) => q.startsWith(`top|${v}|`))!.split('|')[2]; }, (v) => all || own(`top|${v}|`)), sw(CLOTH, l.top, (v) => (l.top = v), (v) => all || own(`top|${l.topStyle}|${v}`))));
      c.append(f(all ? 'Bottom' : 'Bottoms you own', op(BOTTOMS, l.bottomStyle, (v) => { l.bottomStyle = v; if (!all && !own(`bottom|${v}|${l.bottom}`)) l.bottom = +S.clothes.find((q) => q.startsWith(`bottom|${v}|`))!.split('|')[2]; }, (v) => all || own(`bottom|${v}|`)), sw(PANTS, l.bottom, (v) => (l.bottom = v), (v) => all || own(`bottom|${l.bottomStyle}|${v}`))));
      c.append(f('Shoes', sw(SHOES, l.shoes, (v) => (l.shoes = v), (v) => all || own(`shoes|${v}`))));
      c.append(f('Extras', h('div.opt', null, ...([['Cap', 'hat', all || own('hat|1')], ['Glasses', 'glasses', all || own('glasses|1')], ['Backpack', 'bag', all || own('bag|1')]] as [string, 'hat' | 'glasses' | 'bag', boolean][]).filter((q) => q[2]).map(([t, k]) => h(`button${l[k] ? '.on' : ''}` as 'button', { onclick: () => { if (k === 'hat') l.hat = l.hat ? 0 : 1; else l[k] = !l[k]; up(); } }, t))), l.hat || l.bag ? sw(CLOTH, l.accent, (v) => (l.accent = v), (v) => all || own(`hat|1|${v}`) || v === before.accent) : h('span')));
      const n = Math.round(cost() / 10) * 10;
      c.append(h('div', { style: { display: 'flex', gap: '10px', position: 'sticky', bottom: '-20px', background: 'var(--lime)', margin: '0 -22px', padding: '12px 22px 22px', borderTop: '1px solid var(--line)', zIndex: '2' } }, h('button.btn.go', { onclick: () => {
        if (!creator && shop && n > 0 && !g.life.spend(n, 'Clothes')) return;
        for (const k of Object.values(pieceKeys(l))) if (!S.clothes.includes(k)) S.clothes.push(k);
        S.look = { ...l };
        saved = true;
        if (!creator && shop && n) (g.life.stat('clothes'), g.life.feel(0, 0, 0.08));
        const done = creator?.done;
        this.close(!!done);
        done?.(name.trim() || 'Bence');
      } }, creator ? 'Start living' : shop && n > 0 ? `Buy for ${huf(n)}` : 'Wear this'), creator ? null : h('button.btn.sec', { onclick: () => this.close() }, 'Cancel')));
      c.scrollTop = top;
    };
    up();
  }
  hair(clerk: Person) {
    const g = this.g, S = g.S, before = { ...S.look }, l = { ...S.look };
    let saved = false;
    g.preview = true;
    const c = this.sheet('hair', 'Hairdresser', { side: true, onClose: () => { g.preview = false; if (!saved) g.player.ch.setLook(before); } }), price = Math.round(6500 * g.life.discount(clerk.id));
    const draw = () => { clear(c); g.player.ch.setLook({ ...l }); c.append(h('div.fld', null, h('div.lab', null, 'Style'), h('div.opt', null, HAIR.map((n, i) => h(`button${i === l.hairStyle ? '.on' : ''}` as 'button', { onclick: () => { l.hairStyle = i; draw(); } }, n)))), h('div.fld', null, h('div.lab', null, 'Colour'), h('div.sw', null, HAIRS.map((q) => h(`button${q === l.hair ? '.on' : ''}` as 'button', { style: { background: hex(q) }, 'aria-label': hex(q), onclick: () => { l.hair = q; draw(); } })))), l.female ? '' : h('div.fld', null, h('div.lab', null, 'Beard'), h('div.opt', null, ['Shaved', 'Beard'].map((n, i) => h(`button${i === (l.beard ? 1 : 0) ? '.on' : ''}` as 'button', { onclick: () => { l.beard = !!i; draw(); } }, n)))), h('button.btn.go', { onclick: () => { if (!g.life.spend(price, 'Haircut')) return; S.look = { ...l }; saved = true; g.life.feel(0, 0, 0.12); g.life.befriend(clerk.id, 2); this.close(); } }, `Cut for ${huf(price)}`)); };
    draw();
  }

  // ------------------------------------------------------------------------------ inventory and home
  inventory() {
    const g = this.g, L = g.life, draw = () => {
      const c = this.sheet('inventory', 'Backpack'), ids = Object.keys(g.S.inv).filter((i) => ITEMS[i]).sort((a, b) => ITEMS[a].kind.localeCompare(ITEMS[b].kind));
      const S = g.S, bar = (t: string, v: number) => h('div', null, h('span', null, t), h('b', null, h('i', { style: { width: `${v * 100}%`, background: v < 0.25 ? 'var(--sun)' : '' } })));
      const rows = h('div.rows');
      if (!ids.length) rows.append(h('p.empty', null, 'Nothing in your backpack. Shops, bakeries and the forest can change that.'));
      for (const id of ids) {
        const d = ITEMS[id], use = d.kind === 'food' || d.kind === 'drink', b = use ? h('button.btn', { onclick: () => { L.consume(id); draw(); } }, d.kind === 'food' ? 'Eat' : 'Drink') : g.itemUse?.(id) ? h('button.btn', { onclick: () => { const f = g.itemUse!(id)!; this.close(); f.run(); } }, g.itemUse!(id)!.label) : null;
        rows.append(this.row(d.icon, d.name, this.effect(id), `× ${S.inv[id]}`, b));
      }
      c.append(h('div.cols', null, rows, h('div', null, h('div.bars', null, bar('Food', S.hunger), bar('Energy', S.energy), bar('Comfort', S.comfort)), h('p', { style: { color: 'var(--mut)', marginTop: '18px' } }, 'Needs never hurt you. Low food or energy shortens your sprint, high comfort makes people like you faster and improves tips.'))));
    };
    draw();
  }
  fridge() {
    const g = this.g, c = this.sheet('fridge', 'Fridge', { small: true }), ids = Object.keys(g.S.inv).filter((i) => ITEMS[i]?.hunger || ITEMS[i]?.kind === 'drink');
    if (!ids.length) c.append(h('p.empty', null, 'Empty. Groceries you buy end up here and in your backpack.'));
    for (const id of ids) c.append(this.row(ITEMS[id].icon, ITEMS[id].name, this.effect(id), `× ${g.S.inv[id]}`, h('button.btn', { onclick: () => { g.life.consume(id); this.fridge(); } }, 'Have one')));
  }
  cook() {
    const g = this.g, L = g.life, R: { name: string; icon: string; need: [string, number][]; f: [number, number, number]; out?: string }[] = [
      { name: 'Bread with honey', icon: '🍯', need: [['kenyer', 1], ['mez', 1]], f: [0.45, 0.1, 0.12] }, { name: 'Homemade fish soup', icon: '🍲', need: [['ponty', 1], ['kenyer', 1]], f: [0.9, 0.2, 0.25] }, { name: 'Mushroom stew', icon: '🍄', need: [['gomba', 2]], f: [0.7, 0.12, 0.2] }, { name: 'Apple pie', icon: '🥧', need: [['alma', 3], ['kifli', 1]], f: [0.5, 0.1, 0.3] }, { name: 'Grilled pike', icon: '🐟', need: [['csuka', 1]], f: [0.95, 0.25, 0.3] },
    ], c = this.sheet('cook', 'Cook a meal', { small: true });
    for (const r of R) { const ok = r.need.every(([i, n]) => L.count(i) >= n); c.append(this.row(r.icon, r.name, r.need.map(([i, n]) => `${n} × ${ITEMS[i].name} (have ${L.count(i)})`).join(', '), '', h('button.btn', { disabled: !ok, onclick: () => { for (const [i, n] of r.need) L.take(i, n); this.close(); g.routine('Cooking…', 0.6, () => { L.feel(...r.f); L.stat('cooked'); g.hud.toast(`${r.icon}  ${r.name}: delicious.`, 'good'); }); } }, 'Cook'))); }
  }
  atm() {
    const g = this.g, S = g.S, c = this.sheet('atm', 'Cash machine', { small: true }), move = (n: number) => { n = Math.min(n, n > 0 ? S.bank : 0) || Math.max(n, -S.money); S.bank -= n; S.money += n; g.audio?.ui('cash'); this.atm(); };
    c.append(h('div.stat', null, h('div', null, h('b', null, huf(S.bank)), h('span', null, 'savings account')), h('div', null, h('b', null, huf(S.money)), h('span', null, 'cash and card'))), h('p', { style: { color: 'var(--mut)' } }, 'Savings earn 0.4% every day. Rent and bills are taken from your cash first, then from savings.'),
      h('div.lab', null, 'Withdraw'), h('div.opt', null, [5000, 20000, 100000, 1e12].map((n) => h('button', { disabled: S.bank < 1 || (n < 1e12 && S.bank < n), onclick: () => move(n) }, n > 1e11 ? 'Everything' : huf(n)))), h('div', { style: { height: '14px' } }), h('div.lab', null, 'Deposit'), h('div.opt', null, [5000, 20000, 100000, 1e12].map((n) => h('button', { disabled: S.money < 1 || (n < 1e12 && S.money < n), onclick: () => move(-n) }, n > 1e11 ? 'Everything' : huf(n)))));
  }
  history() {
    const c = this.sheet('history', 'Local history shelf', { small: true });
    for (const [t, x] of [
      ['Two villages, one town', 'Bia and Torbágy grew up as separate villages on two sides of the hills. They were united in 1966 and became a town in 2007.'],
      ['The viaduct', 'The first railway bridge over the Füzes valley was finished in 1884, the second in 1898. The line was moved in the 1970s; the empty bridges stayed and one of them is now a walkway.'],
      ['Stone bees', 'The Kaptárkövek are limestone cliffs with carved niches. Nobody has proved what the niches were for: beekeeping, offerings or something else.'],
      ['The castle', 'The Sándor–Metternich house belonged to the family of Móric Sándor, the “devil rider” who was famous all over Europe for his stunts on horseback.'],
    ]) c.append(h('h5', { style: { font: '600 21px var(--cond)', margin: '0 0 3px' } }, t), h('p', { style: { margin: '0 0 18px' } }, x));
    if (this.g.once('history')) (this.g.life.feel(0, 0, 0.1), this.g.life.stat('read'));
    this.g.events.emit('history', null);
  }
  text(title: string, ...paras: string[]) { const c = this.sheet('text', title, { small: true }); for (const p of paras) c.append(h('p', null, p)); }
  stop(name: string, list: { line: string; min: number }[], stops: { line: string; names: string[] }[], wait?: () => void) {
    const c = this.sheet('stop', name || 'Bus stop', { small: true });
    if (!list.length) c.append(h('p.empty', null, 'No bus calls here today. Look for a stop on one of the two town lines on your map.'));
    for (const l of list.slice(0, 4)) c.append(this.row('🚌', l.line, l.min < 0.6 ? 'arriving now' : `in about ${Math.ceil(l.min)} min`, ''));
    for (const s of stops) c.append(h('p', { style: { color: 'var(--mut)' } }, `${s.line}: ${s.names.join(' – ')}`));
    c.append(h('p', null, 'Wait at the stop. When the doors open, press E to board. A ticket is 250 Ft.'), wait && list.length ? h('button.btn', { onclick: () => { this.close(); wait(); } }, 'Wait until it comes') : '');
  }
}
