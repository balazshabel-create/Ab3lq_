import { hash2, pick } from '../core/math';
import type { Game } from '../game/game';
import { ITEMS } from '../game/items';
import { serviceOptions } from '../game/services';
import type { Node_, Option } from '../ui/dialog';
import { LANDMARKS } from '../world/landmarks';
import { CAT_INFO, type Place, type PlaceCat } from '../world/places';
import { type Person, relLevel } from './people';

const SMALL: Record<Person['persona'], string[]> = {
  cheerful: ['Couldn’t be better! Look at that light on the hills.', 'Great! My neighbour gave me a whole box of apricots.', 'Lovely day to be outside, isn’t it?'],
  grumpy: ['Fine. Until someone parked across my gate again.', 'My knee says rain. My knee is never wrong.', 'Everyone is in a hurry these days. Everyone.'],
  shy: ['Oh… hello. Fine, thank you.', 'I was just… thinking. All good.', 'I like it when the streets are quiet like this.'],
  chatty: ['Where do I start! The bakery queue was out the door, and then the bus…', 'Did you hear? They saw deer in the gardens by the forest again!', 'I just had coffee with three people and I still have news for you.'],
  sporty: ['Full of energy. I did the loop over Nyakas-kő this morning.', 'Good! My legs hurt, which means it worked.', 'I am trying to beat my time on the viaduct cycle path.'],
  nostalgic: ['I remember when trains still crossed the viaduct. The windows would hum.', 'Bia and Torbágy were two villages, you know. They joined in 1966.', 'My grandmother sold milk where the car park is now.'],
  dreamy: ['The clouds looked like a fish earlier. Then like a bigger fish.', 'I keep wondering who scratched those niches into the Kaptárkövek.', 'If you stand under the viaduct at dusk you can hear the creek echo.'],
};
const HOBBY: Record<Person['hobby'], string> = {
  fishing: 'I fish whenever I can. The Biai lake for carp, Peca-tó when I want peace.', dog: 'My dog decides where we go. Usually down to the Füzes creek.', jogging: 'I run. Iharos valley is shady and the ground is soft.', football: 'Football! There is usually a game at the pitches after school.',
  gardening: 'My garden. Tomatoes, roses and a war with the snails.', photography: 'Photography. Madárszirt just before sunset is hard to beat.', hiking: 'Hiking. The blue trail over Nyakas-kő is the classic one.', reading: 'I read a lot. The library lady knows my name and my deadlines.', cycling: 'Cycling. You can ride right across the old viaduct now.', cooking: 'Cooking. Ask me about fish soup and we will be here till night.',
};
const JOKES = ['Why did the cyclist cross the viaduct? Because the trains stopped doing it.', 'I told my car a joke about the M1. It got stuck on it.', 'What is the fastest thing in Biatorbágy? News at the bakery.'];

export function speaker(g: Game, p: Person) {
  const v = g.life.relOf(p.id);
  return { name: p.name, sub: `${p.job}, ${p.age}`, mood: relLevel(v) };
}

/** Builds the conversation with a resident from who they are, how well you know them and what is going on. */
export function talk(g: Game, p: Person, indoors = false, at: Place | null = null): Node_ {
  const r = g.life.rel(p.id), S = g.S, first = !r.met;
  r.met++;
  const today = r.last === S.day;
  const greet = first ? (p.persona === 'grumpy' ? 'Yes? Do I know you?' : p.persona === 'shy' ? 'Um… hello. I don’t think we’ve met.' : `Jó ${S.hour < 9 ? 'reggelt' : S.hour < 18 ? 'napot' : 'estét'}! I don’t think we’ve met. I’m ${p.first}.`)
    : r.v <= -10 ? 'You again. Make it quick.' : r.v >= 75 ? `${S.name}! I was hoping to see you.` : r.v >= 40 ? `Szia, ${S.name}! How is life?` : r.v >= 12 ? `Hello, ${S.name}!` : 'Hello again. What can I do for you?';
  const slot = g.town.at(p, S.day, S.hour);
  const bump = (n: number) => { g.life.befriend(p.id, n); g.dialog.setMood(relLevel(g.life.relOf(p.id))); };
  const menu = (text: string): Node_ => ({ text, options: options() });

  const options = (): Option[] => {
    const o: Option[] = [];
    o.push(...(g.happen?.options(p, menu) ?? []), ...(g.missions?.options(p, menu) ?? []));
    if (at) o.push(...serviceOptions(g, at, menu));
    const job = at && !g.jobs?.on ? g.jobs?.forPlace(at.cat) : null;
    if (job && at) o.push({ label: job.ask, sub: job.pay, run: () => ({ text: `${job.text} ${g.jobs!.level(job.id) ? 'You know how it works.' : 'You could start right away.'}`, options: [{ label: 'I’ll start now', run: () => { g.later(0.05, () => { if (job.id === 'food' || job.id === 'courier' || job.id === 'park') g.indoor.leave(); g.later(0.9, () => g.jobs!.start(job.id, at, p)); }); return null; } }, { label: 'Maybe later', run: () => menu('You know where to find us.') }] }) });
    o.push({ label: 'How are you today?', run: () => {
      if (r.last !== S.day) (r.last = S.day), bump(p.persona === 'chatty' || p.persona === 'cheerful' ? 5 : 4);
      const w = g.wx.rain > 0.3 ? ' And this rain! Good for the gardens at least.' : S.hour > 20 ? ' It is getting late, though.' : '';
      return menu(pick(Math.random, SMALL[p.persona]) + w);
    } });
    o.push({ label: 'What do you do here?', run: () => { g.life.stat('smalltalk'); return menu(`I’m ${slot.kind === 'work' ? 'at work: ' : 'just '}${slot.kind === 'work' ? `${p.job} at ${p.work?.name ?? 'work'}` : slot.kind === 'home' || slot.kind === 'patrol' ? 'out for a bit' : slot.label}. ${p.role === 'staff' && slot.kind !== 'work' ? `I work at ${p.work!.name}. ` : p.role === 'commuter' ? `During the week I’m a ${p.job.replace(' in Budapest', '')}. ` : ''}I live on ${p.home.street || 'the hill'}. ${HOBBY[p.hobby]}`); } });
    o.push({ label: 'Any tips about the town?', run: () => {
      const un = LANDMARKS.filter((l) => !S.found.includes(l.id));
      const near = un.sort((a, b) => Math.hypot(a.x - p.hx, a.z - p.hz) - Math.hypot(b.x - p.hx, b.z - p.hz)).slice(0, 5), l = near.length ? pick(Math.random, near) : pick(Math.random, LANDMARKS), c = r.v >= 12 && Math.random() < 0.55 ? g.hintCollectible?.() : null;
      if (c) return { text: `Since you ask nicely: ${c.text}`, options: [{ label: 'Show me on the map', run: () => { g.nav.set(c.x, c.z, 'Something hidden'); return menu('Look carefully, it is easy to miss.'); } }, { label: 'I’ll find it myself', run: () => menu('That’s the spirit.') }] };
      return { text: `Have you been to ${l.hu}? ${l.info.split('. ')[0]}.`, options: [{ label: 'Set a route there', run: () => { g.nav.set(l.x, l.z, l.name); return menu('Take your time, and take a photo.'); } }, { label: 'Tell me more', run: () => menu(l.info) }, { label: 'Maybe later', run: () => menu('It isn’t going anywhere.') }] };
    } });
    o.push({ label: 'How do I get to…', run: () => ({ text: 'What are you looking for?', options: ([['a food shop', ['grocery', 'bakery']], ['a restaurant', ['restaurant', 'pub', 'fastfood']], ['a café', ['cafe']], ['clothes', ['clothes']], ['a petrol station', ['fuel']], ['a car repair shop', ['garage']], ['a car dealer', ['cardealer']]] as [string, PlaceCat[]][]).map(([t, c]) => ({ label: t[0].toUpperCase() + t.slice(1), run: () => { const w = g.worldPos(), q = g.places.nearest(w.x, w.z, (k) => c.includes(k.cat) && S.hour >= CAT_INFO[k.cat].open && S.hour < CAT_INFO[k.cat].close - 0.3) ?? g.places.nearest(w.x, w.z, (k) => c.includes(k.cat)); if (!q) return menu('Not around here, sorry.'); g.nav.set(q.x, q.z, q.name); return menu(`Try ${q.name}. I’ll point it out on your map.`); } })) }) });
    const gifts = Object.keys(S.inv).filter((i) => ITEMS[i]?.gift);
    if (gifts.length && !first) o.push({ label: 'I brought you something', sub: r.gift === S.day ? 'already given today' : undefined, off: r.gift === S.day, run: () => ({ text: 'For me? Really?', options: [...gifts.slice(0, 7).map((i) => ({ label: `${ITEMS[i].icon} ${ITEMS[i].name}`, run: () => {
      g.life.take(i);
      r.gift = S.day;
      const loves = (p.hobby === 'reading' && i === 'konyv') || (p.hobby === 'gardening' && (i === 'palanta' || i === 'viragcsokor')) || (p.hobby === 'fishing' && ['ponty', 'csuka', 'keszeg'].includes(i)) || (p.hobby === 'cooking' && ['mez', 'gomba', 'ponty', 'csuka'].includes(i));
      bump((ITEMS[i].gift ?? 5) * (loves ? 1.7 : 1));
      g.life.stat('gifts');
      return menu(loves ? 'How did you know?! This is exactly my thing. Thank you!' : p.persona === 'grumpy' ? 'Hm. Well. That’s… decent of you.' : 'How kind of you, thank you!');
    } })), { label: 'Never mind', run: () => menu('You are a strange one.') }] }) });
    o.push({ label: 'Tell a joke', off: today && hash2(p.n, S.day, 7) < 0.3, run: () => {
      const good = Math.random() < { cheerful: 0.95, grumpy: 0.25, shy: 0.7, chatty: 0.9, sporty: 0.7, nostalgic: 0.6, dreamy: 0.65 }[p.persona];
      if (r.last !== S.day) (r.last = S.day), bump(good ? 5 : -1);
      if (good) g.crowd.has(p.id)?.ch.play('cheer', 1.1);
      return menu(`“${pick(Math.random, JOKES)}” ${good ? '— Ha! I’m stealing that one.' : '— …I see.'}`);
    } });
    if (r.v >= 40 && !indoors) {
      const a = g.crowd.has(p.id);
      if (a) o.push(g.companion === a ? { label: 'Let’s say goodbye here', run: () => { g.companion = null; a.mode = 'spot'; (a as any).back = null; return { text: 'It was good to spend time with you. Szia!', options: [{ label: 'Szia!', run: () => null }] }; } } : { label: 'Want to walk with me?', run: () => { (a as any).back = null; g.companion = a; a.mode = 'follow'; if (a.seat >= 0) (g.props.seats[a.seat].used = false), (a.seat = -1); a.ch.hold(null); a.ch.anim = 'move'; return { text: 'With pleasure. You lead the way!', options: [{ label: 'Let’s go', run: () => null }] }; } });
    }
    o.push({ label: 'Goodbye', run: () => null });
    // keep the window to nine entries, farewell last
    return o.filter((q) => !q.off).length > 9 ? [...o.filter((q) => !q.off).slice(0, 8), o[o.length - 1]] : o;
  };
  if (first) g.life.stat('met');
  return menu(greet);
}
