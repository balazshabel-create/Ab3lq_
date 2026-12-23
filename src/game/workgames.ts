import { pick } from '../core/math';
import { clear, h, huf } from '../ui/dom';
import type { Place } from '../world/places';
import type { Game } from './game';
import { ITEMS, STOCK } from './items';

const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/** Runs fn every animation frame until it returns false or the panel is closed. */
function loop(g: Game, id: string, fn: (dt: number) => boolean) {
  let last = performance.now();
  const f = (t: number) => { if (g.panels.open !== id) return; const dt = Math.min(0.05, (t - last) / 1000); last = t; if (fn(dt)) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}

/** Serve customers: hand over what they asked for, then give the right change. */
export function shopGame(g: Game, pl: Place, done: (score: number) => void) {
  const stock = (STOCK[pl.cat] ?? STOCK.grocery)!.slice(0, 9), N = 8;
  let n = 0, pts = 0, finished = false;
  const c = g.panels.sheet('shift', `Behind the counter at ${pl.name}`, { onClose: () => { if (!finished) g.hud.toast('You left the shift early.', 'info'); } });
  const say = h('p', { style: { font: '600 26px/1.2 var(--cond)', minHeight: '62px', margin: '0' } }), info = h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }), meter = h('div.time', null, h('i')), area = h('div.pick');
  c.append(say, info, meter, area);
  const next = () => {
    if (n++ >= N) { finished = true; g.panels.close(); return done(pts / (N * 2)); }
    const want = shuffle([...stock]).slice(0, 1 + Math.floor(Math.random() * Math.min(3, 1 + n / 2))), who = g.town.random(), got: string[] = [];
    let t = 20, stage = 0, over = false;
    const list = want.map((i, k) => (k === 0 ? '' : k === want.length - 1 ? ' and ' : ', ') + ITEMS[i].name.toLowerCase()).join('');
    say.textContent = `${who.first}: “${pick(Math.random, ['Jó napot!', 'Szia!', 'Hello!'])} ${list[0].toUpperCase() + list.slice(1)}, please.”`;
    info.textContent = `Customer ${n} of ${N}`;
    const after = (ok: boolean, msg: string) => { if (over) return; over = true; if (ok) pts++; g.audio?.ui(ok ? 'cash' : 'no'); info.textContent = msg; g.panels.open === 'shift' && setTimeout(() => g.panels.open === 'shift' && next(), 750); };
    clear(area);
    for (const id of shuffle([...stock])) area.append(h('button', { onclick: (e: MouseEvent) => {
      if (stage || over || got.includes(id)) return;
      const b = e.currentTarget as HTMLElement;
      if (!want.includes(id)) { b.classList.add('bad'); t -= 4; g.audio?.ui('no'); return; }
      got.push(id);
      b.classList.add('ok');
      g.audio?.ui('pick');
      if (got.length === want.length) { pts++; stage = 1; change(); }
    } }, h('span', null, ITEMS[id].icon), ITEMS[id].name));
    const change = () => {
      const sum = want.reduce((q, i) => q + ITEMS[i].price, 0), note = [500, 1000, 2000, 5000, 10000, 20000].find((q) => q > sum) ?? 20000, right = note - sum, opts = new Set([right]);
      while (opts.size < 4) { const v = right + pick(Math.random, [-1, 1]) * pick(Math.random, [10, 50, 100, 200, 300, 500]); if (v > 0) opts.add(v); }
      say.textContent = `Together ${huf(sum)}. ${who.first} pays with ${huf(note)}. How much change?`;
      clear(area);
      for (const v of shuffle([...opts])) area.append(h('button', { onclick: () => after(v === right, v === right ? 'Correct. Szép napot!' : `It should have been ${huf(right)}.`) }, huf(v)));
    };
    loop(g, 'shift', (dt) => { if (over) return false; t -= dt; (meter.firstChild as HTMLElement).style.width = `${Math.max(0, t / 20) * 100}%`; if (t <= 0) { after(false, `${who.first} could not wait any longer.`); return false; } return true; });
  };
  next();
}

const FAULTS: [string, string, string[]][] = [
  ['It squeals every time I brake.', 'Brake pads', ['Spark plugs', 'Wiper blades', 'Fuel filter']], ['It clicks but will not start in the morning.', 'Battery', ['Exhaust', 'Brake pads', 'Air filter']], ['It shakes and misses when I accelerate.', 'Spark plugs', ['Battery', 'Headlight bulb', 'Shock absorber']], ['It bounces like a boat after every bump.', 'Shock absorber', ['Air filter', 'Battery', 'Clutch']],
  ['The engine revs, but the car hardly pulls.', 'Clutch', ['Wiper blades', 'Battery', 'Thermostat']], ['The temperature needle climbs into the red.', 'Thermostat', ['Brake pads', 'Clutch', 'Headlight bulb']], ['It got very loud under the floor.', 'Exhaust', ['Spark plugs', 'Air filter', 'Thermostat']], ['It drinks petrol and feels short of breath.', 'Air filter', ['Shock absorber', 'Exhaust', 'Wiper blades']],
];
/** Find the fault, then stop the wrench inside the green field four times. */
export function mechanicGame(g: Game, done: (score: number) => void) {
  const cars = shuffle([...FAULTS]).slice(0, 3);
  let k = 0, pts = 0, finished = false, act: (() => void) | null = null;
  const key = (e: KeyboardEvent) => { if (act && (e.code === 'Space' || e.code === 'KeyE')) (e.preventDefault(), e.stopImmediatePropagation(), act()); };
  const c = g.panels.sheet('shift', 'Workshop', { small: true, onClose: () => { removeEventListener('keydown', key, true); if (!finished) g.hud.toast('You left the shift early.', 'info'); } });
  addEventListener('keydown', key, true);
  const next = () => {
    if (k >= cars.length) { finished = true; g.panels.close(); return done(pts / 15); }
    const [text, part, wrong] = cars[k++];
    clear(c);
    c.append(h('p', { style: { font: '600 25px/1.2 var(--cond)' } }, `“${text}”`), h('p', { style: { color: 'var(--mut)' } }, `Car ${k} of ${cars.length}. Which part do you replace?`));
    const box = h('div.pick', null, shuffle([part, ...wrong]).map((p) => h('button', { onclick: () => { const ok = p === part; if (ok) pts++; g.audio?.ui(ok ? 'pick' : 'no'); bolts(ok ? `${p}: that was it.` : `No, it was the ${part.toLowerCase()}.`); } }, p)));
    c.append(box);
  };
  const bolts = (msg: string) => {
    clear(c);
    let i = 0, t = Math.random() * 6, w = 0.24, at = 0.4;
    const u = h('u'), n = h('i'), text = h('p', { style: { color: 'var(--mut)' } }, 'Tighten the bolts: press Space or E while the wrench is in the green field.'), dots = h('p', { style: { font: '700 30px var(--cond)', letterSpacing: '6px' } }, '○○○○');
    const place = () => { w = 0.24 - i * 0.035; at = 0.08 + Math.random() * (0.84 - w); u.style.left = `${at * 100}%`; u.style.width = `${w * 100}%`; };
    c.append(h('p', { style: { font: '600 25px/1.2 var(--cond)' } }, msg), text, h('div.wrench', null, u, n), dots, h('button.btn', { onclick: () => act?.() }, 'Tighten'));
    place();
    let x = 0, marks = '';
    act = () => { const ok = x >= at && x <= at + w; if (ok) pts++; marks += ok ? '●' : '✕'; g.audio?.ui(ok ? 'wrench' : 'no'); dots.textContent = marks + '○○○○'.slice(marks.length); if (++i >= 4) { act = null; setTimeout(() => g.panels.open === 'shift' && next(), 650); } else place(); };
    const run = i;
    loop(g, 'shift', (dt) => { t += dt * (1.7 + i * 0.35 + k * 0.2); x = 0.5 - 0.5 * Math.cos(t); n.style.left = `calc(${x * 100}% - 2px)`; return !!act && run === 0; });
  };
  next();
}
