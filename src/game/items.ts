import type { PlaceCat } from '../world/places';

export type ItemKind = 'food' | 'drink' | 'gift' | 'tool' | 'misc' | 'quest';
export interface ItemDef { id: string; name: string; icon: string; kind: ItemKind; price: number; desc: string; hunger?: number; energy?: number; comfort?: number; gift?: number }

const I = (id: string, name: string, icon: string, kind: ItemKind, price: number, desc: string, o: Partial<ItemDef> = {}): ItemDef => ({ id, name, icon, kind, price, desc, ...o });
export const ITEMS: Record<string, ItemDef> = Object.fromEntries([
  I('kifli', 'Kifli', '🥐', 'food', 90, 'Fresh crescent roll.', { hunger: 0.08 }),
  I('pogacsa', 'Pogácsa', '🧆', 'food', 280, 'Savoury cheese scone.', { hunger: 0.14, comfort: 0.03 }),
  I('csiga', 'Kakaós csiga', '🍥', 'food', 620, 'Cocoa swirl, still warm.', { hunger: 0.2, comfort: 0.06 }),
  I('kenyer', 'Loaf of bread', '🍞', 'food', 950, 'Crusty white loaf, a kilo.', { hunger: 0.3 }),
  I('rudi', 'Túró Rudi', '🍫', 'food', 290, 'Chocolate-coated curd bar.', { hunger: 0.09, comfort: 0.07, gift: 3 }),
  I('alma', 'Apple', '🍎', 'food', 130, 'From an orchard above the town.', { hunger: 0.08, energy: 0.02 }),
  I('szendvics', 'Sandwich', '🥪', 'food', 1050, 'Ham, cheese and paprika.', { hunger: 0.32 }),
  I('langos', 'Lángos', '🫓', 'food', 1900, 'Sour cream, cheese, garlic.', { hunger: 0.45, comfort: 0.08 }),
  I('pizza', 'Pizza', '🍕', 'food', 3200, 'Whole pizza, stone baked.', { hunger: 0.6, comfort: 0.08 }),
  I('gyros', 'Gyros plate', '🥙', 'food', 2700, 'Filling and fast.', { hunger: 0.55 }),
  I('hamburger', 'Hamburger', '🍔', 'food', 2900, 'With pickles from the market.', { hunger: 0.5, comfort: 0.05 }),
  I('gulyas', 'Gulyás soup', '🍲', 'food', 2900, 'A deep bowl with fresh bread.', { hunger: 0.6, energy: 0.08, comfort: 0.12 }),
  I('halaszle', 'Fish soup', '🐟', 'food', 3600, 'Carp, onions, plenty of paprika.', { hunger: 0.6, energy: 0.08, comfort: 0.12 }),
  I('schnitzel', 'Rántott hús', '🍽️', 'food', 3900, 'Schnitzel larger than its plate.', { hunger: 0.75, comfort: 0.12 }),
  I('palacsinta', 'Palacsinta', '🥞', 'food', 1500, 'Two pancakes with apricot jam.', { hunger: 0.3, comfort: 0.15 }),
  I('fagyi', 'Ice cream', '🍦', 'food', 750, 'One scoop, any flavour.', { hunger: 0.1, comfort: 0.12 }),
  I('viz', 'Mineral water', '💧', 'drink', 320, 'Half a litre.', { energy: 0.05 }),
  I('kave', 'Coffee', '☕', 'drink', 690, 'A strong espresso.', { energy: 0.24, comfort: 0.03 }),
  I('limonade', 'Lemonade', '🍋', 'drink', 1090, 'Elderflower and lemon.', { energy: 0.12, comfort: 0.08 }),
  I('szorp', 'Raspberry soda', '🥤', 'drink', 550, 'Málnaszörp with soda water.', { energy: 0.1, comfort: 0.05 }),
  I('forro', 'Hot chocolate', '🍫', 'drink', 990, 'Thick enough for a spoon.', { energy: 0.12, comfort: 0.18, hunger: 0.05 }),
  I('viragcsokor', 'Bouquet', '💐', 'gift', 3500, 'Seasonal flowers. Most people love them.', { gift: 14 }),
  I('bonbon', 'Box of chocolates', '🎀', 'gift', 2400, 'A safe present.', { gift: 10 }),
  I('konyv', 'Local history book', '📖', 'gift', 4200, 'Pictures of old Bia and Torbágy.', { gift: 12 }),
  I('mez', 'Acacia honey', '🍯', 'gift', 2600, 'From hives near Iharos.', { gift: 10, hunger: 0.06 }),
  I('keramia', 'Painted jug', '🏺', 'gift', 5400, 'Hand-painted ceramics.', { gift: 15 }),
  I('jatek', 'Wooden toy', '🧸', 'gift', 3900, 'Made in a small workshop.', { gift: 9 }),
  I('palanta', 'Potted plant', '🪴', 'gift', 2200, 'Easy to keep alive.', { gift: 8 }),
  I('bot', 'Fishing rod', '🎣', 'tool', 9900, 'Lets you fish from the piers of the lakes.'),
  I('csali', 'Bait', '🪱', 'tool', 90, 'One cast each. Fish bite better with bait.'),
  I('foci', 'Football', '⚽', 'tool', 5500, 'Drop it anywhere and play.'),
  I('kosar', 'Basketball', '🏀', 'tool', 6200, 'For the courts around town.'),
  I('elemlampa', 'Torch', '🔦', 'tool', 4500, 'Switches on by itself after dark.'),
  I('bakancs', 'Hiking boots', '🥾', 'tool', 18900, 'Hills and long walks tire you far less.'),
  I('szerszam', 'Toolbox', '🧰', 'tool', 14900, 'Repairs a vehicle by half, anywhere.'),
  I('fenykep', 'Camera', '📷', 'tool', 64000, 'Photos sell for twice as much, with a longer zoom.'),
  I('kanna', 'Fuel can', '⛽', 'tool', 7200, 'Ten litres for an empty tank.'),
  I('ujsag', 'Local newspaper', '🗞️', 'misc', 450, 'Lists today’s events and odd jobs.'),
  I('gomba', 'Porcini', '🍄', 'food', 0, 'Found under oak trees.', { hunger: 0.12, gift: 7 }),
  I('ponty', 'Carp', '🐟', 'misc', 0, 'Restaurants buy it.', { gift: 6 }),
  I('keszeg', 'Bream', '🐠', 'misc', 0, 'Restaurants buy it.', { gift: 3 }),
  I('csuka', 'Pike', '🦈', 'misc', 0, 'A rare catch. Restaurants pay well.', { gift: 10 }),
  I('csizma', 'Old boot', '👢', 'misc', 0, 'Not a fish.'),
  I('level', 'Old letter', '✉️', 'quest', 0, 'Faded ink, dated 1884.'),
  I('kulcs', 'Rusty key', '🗝️', 'quest', 0, 'Stamped with the number 4.'),
  I('terkep', 'Survey sketch', '🗺️', 'quest', 0, 'A builder’s sketch of the valley.'),
  I('doboz', 'Time capsule', '📦', 'quest', 0, 'A tin box, soldered shut.'),
  I('csomag', 'Parcel', '📦', 'quest', 0, 'To be delivered.'),
].map((d) => [d.id, d]));

/** What each kind of business sells over the counter. */
export const STOCK: Partial<Record<PlaceCat, string[]>> = {
  grocery: ['kifli', 'kenyer', 'szendvics', 'rudi', 'alma', 'viz', 'szorp', 'bonbon', 'mez'], bakery: ['kifli', 'pogacsa', 'csiga', 'kenyer', 'szendvics', 'kave'], cafe: ['kave', 'limonade', 'forro', 'fagyi', 'palacsinta', 'csiga', 'szendvics'],
  restaurant: ['gulyas', 'halaszle', 'schnitzel', 'palacsinta', 'limonade', 'kave', 'viz'], pub: ['szorp', 'limonade', 'pogacsa', 'hamburger', 'kave', 'viz'], fastfood: ['pizza', 'gyros', 'hamburger', 'langos', 'szorp', 'viz'],
  hardware: ['szerszam', 'elemlampa', 'kanna', 'csali', 'bot', 'palanta'], fuel: ['szendvics', 'kave', 'viz', 'szorp', 'rudi', 'kanna', 'elemlampa', 'ujsag'], garden: ['palanta', 'viragcsokor', 'csali'], florist: ['viragcsokor', 'palanta', 'bonbon'],
  gifts: ['konyv', 'keramia', 'jatek', 'bonbon'], electronics: ['fenykep', 'elemlampa'], pharmacy: ['viz', 'mez'], tobacco: ['ujsag', 'viz', 'szorp', 'rudi'], petshop: ['csali', 'jatek'], bikes: ['viz', 'szerszam'], hotel: ['kave', 'szendvics', 'viz'], post: ['ujsag', 'konyv'], culture: ['kave', 'pogacsa', 'konyv'], library: ['konyv'],
  gym: ['viz', 'foci', 'kosar', 'szendvics'], clothes: ['bakancs', 'foci', 'kosar', 'bot'], stable: ['alma', 'viz'], garage: ['szerszam', 'kanna'], church: [], townhall: ['konyv', 'ujsag'],
};
export const FISH_PRICE: Record<string, number> = { ponty: 2400, keszeg: 900, csuka: 6500, gomba: 1200 };
