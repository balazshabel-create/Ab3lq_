import type { Game } from '../game/game';
import { JOBS } from '../game/jobs';
import { deleteSlot, defaultSettings, newSave, readSlot, type Settings, SLOTS, writeSettings } from '../game/state';
import { LANDMARKS } from '../world/landmarks';
import { CAT_EN, CAT_INFO, isOpen, type PlaceCat } from '../world/places';
import { clear, h, huf, metres } from './dom';
import { drawMarker } from './hud';
import type { Marker } from './mapview';
import { relLevel } from '../npc/people';

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const KEYS: [string, string][] = [['W A S D', 'walk, drive'], ['Mouse', 'look around'], ['Shift', 'sprint'], ['Ctrl', 'walk slowly'], ['Space', 'jump, handbrake'], ['E', 'talk, use, enter'], ['F', 'get in or out of a vehicle'], ['X', 'sit down, stand up, second action'], ['C', 'camera (photography)'], ['V', 'change view'], ['H', 'horn'], ['L', 'headlights'], ['G', 'wave'], ['M', 'map'], ['J', 'journal'], ['I or Tab', 'backpack'], ['B', 'your vehicles'], ['P', 'phone'], ['Esc', 'pause']];

/** Main menu, pause menu, saves, settings, journal and the town map. */
export class Menus {
  private box: HTMLElement | null = null;
  inMain = false;
  constructor(private g: Game, private parent: HTMLElement) {}

  // ---------------------------------------------------------------- main menu
  main() {
    const g = this.g, last = [...SLOTS].map((s) => [s, readSlot(s)] as const).filter((q) => q[1]).sort((a, b) => (b[1]!.saved ?? 0) - (a[1]!.saved ?? 0))[0];
    this.close();
    this.inMain = true;
    g.menuMode(true);
    const b = (label: string, sub: string, run: () => void, off = false) => h('button', { onclick: run, disabled: off }, label, sub ? h('small', null, sub) : null);
    this.box = h('div.main', null, h('div.l', null, h('h1', null, 'Biatorbágy Life'), h('p.sub', null, 'A town, its hills and its people. Live here the way you like.'), h('nav', null,
      b('Continue', last ? `${last[1]!.name}, day ${last[1]!.day}` : '', () => last && this.load(last[0]), !last),
      b('New life', '', () => this.create()), b('Load', '', () => this.saves('load'), !last), b('Settings', '', () => this.settings()), b('Controls', '', () => this.controls()), b('About', '', () => this.about())),
      h('div.foot', { html: 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). Elevation: SRTM, Mapzen Terrain Tiles. Residents, prices and stories are fictional.' })), h('div'));
    this.parent.append(this.box);
    (this.box.querySelector('nav button:not([disabled])') as HTMLElement)?.focus({ preventScroll: true });
  }
  private close() { this.box?.remove(); this.box = null; this.inMain = false; }
  private create() {
    const g = this.g;
    this.close();
    g.fresh(newSave());
    g.panels.wardrobe(false, null, { name: g.S.name, done: (name) => { g.S.name = name; g.begin(); g.intro(); } });
  }
  private load(slot: string) {
    const g = this.g, d = readSlot(slot);
    if (!d) return;
    this.close();
    g.fresh(d);
    g.hud.fade(true, `Day ${d.day}`);
    setTimeout(() => { g.begin(); g.hud.fade(false); }, 350);
  }

  // ---------------------------------------------------------------- pause, saves, settings
  pause() {
    const g = this.g, c = g.panels.sheet('pause', 'Paused', { small: true }), b = (t: string, f: () => void) => h('button', { onclick: f }, t);
    c.append(h('nav.menu', null, b('Resume', () => g.panels.close()), b('Map', () => this.map()), b('Journal', () => this.journal('missions')), b('Save', () => this.saves('save')), b('Load', () => this.saves('load')), b('Settings', () => this.settings()), b('Controls', () => this.controls()), b('Save and go to the main menu', () => { g.save('auto'); g.panels.close(true); this.main(); })));
  }
  private back() { return this.inMain ? h('button.btn.sec', { onclick: () => this.g.panels.close() }, 'Back') : h('button.btn.sec', { onclick: () => this.pause() }, 'Back'); }
  saves(mode: 'save' | 'load') {
    const g = this.g, c = g.panels.sheet('saves', mode === 'save' ? 'Save game' : 'Load game', { small: true });
    for (const s of SLOTS) {
      if (mode === 'save' && s === 'auto') continue;
      const d = readSlot(s), when = d?.saved ? new Date(d.saved).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
      c.append(h('div.row', null, h('div.ic', null, s === 'auto' ? '⟳' : s), h('div', null, h('h5', null, d ? `${d.name}, day ${d.day}` : 'Empty'), h('p', null, d ? `${huf(d.money + d.bank)}, played ${Math.floor(d.played / 3600)} h ${Math.floor((d.played / 60) % 60)} min. ${when}` : s === 'auto' ? 'Written automatically while you play.' : 'Nothing saved here yet.')), h('div.pr'), h('div', { style: { display: 'flex', gap: '6px' } },
        mode === 'save' ? h('button.btn', { onclick: () => { g.save(s); this.saves('save'); g.hud.toast('Game saved.', 'good', 1800); } }, d ? 'Overwrite' : 'Save here') : h('button.btn', { disabled: !d, onclick: () => { g.panels.close(true); this.load(s); } }, 'Load'),
        d && s !== 'auto' ? h('button.btn.sec', { onclick: (e: MouseEvent) => { const t = e.currentTarget as HTMLElement; if (t.textContent === 'Delete') t.textContent = 'Really?'; else { deleteSlot(s); this.saves(mode); } } }, 'Delete') : null)));
    }
    c.append(h('div', { style: { marginTop: '18px' } }, this.back()));
  }
  settings() {
    const g = this.g, S = g.settings, c = g.panels.sheet('settings', 'Settings', { small: true }), box = h('div.set');
    const apply = () => { writeSettings(S); g.applySettings(); };
    const opt = <K extends keyof Settings>(t: string, k: K, vals: [string, Settings[K]][]) => { const o = h('div.opt'), draw = () => o.replaceChildren(...vals.map(([n, v]) => h(`button${S[k] === v ? '.on' : ''}` as 'button', { onclick: () => { S[k] = v; apply(); draw(); } }, n))); draw(); box.append(h('span', null, t), o); };
    const range = (t: string, k: 'volume' | 'music' | 'sens' | 'fov', a: number, b: number, s: number) => box.append(h('label', { for: `s-${k}` }, t), h('input', { id: `s-${k}`, type: 'range', min: String(a), max: String(b), step: String(s), value: String(S[k]), oninput: (e: Event) => { S[k] = +(e.target as HTMLInputElement).value; apply(); } }));
    opt('Graphics', 'quality', [['Low', 'low'], ['Medium', 'medium'], ['High', 'high'], ['Ultra', 'ultra']]);
    opt('Sharpness', 'adapt', [['Adapt to speed', true], ['Always full', false]]);
    opt('Traffic', 'traffic', [['Light', 0.5], ['Normal', 1], ['Busy', 1.5]]);
    opt('People', 'people', [['Few', 0.5], ['Normal', 1], ['Many', 1.5]]);
    opt('A day lasts', 'dayMinutes', [['18 min', 18], ['36 min', 36], ['60 min', 60], ['120 min', 120]]);
    opt('Hunger and energy', 'needs', [['On', true], ['Off', false]]);
    opt('Name tags', 'labels', [['On', true], ['Off', false]]);
    opt('Seasons', 'season', [['Change', 'auto'], ['Spring', 'spring'], ['Summer', 'summer'], ['Autumn', 'autumn'], ['Winter', 'winter']]);
    range('Volume', 'volume', 0, 1, 0.05);
    range('Music', 'music', 0, 1, 0.05);
    range('Look sensitivity', 'sens', 0.3, 2.5, 0.05);
    range('Field of view', 'fov', 50, 85, 1);
    opt('Invert look', 'invertY', [['Off', false], ['On', true]]);
    c.append(box, h('div', { style: { marginTop: '22px', display: 'flex', gap: '10px' } }, this.back(), h('button.btn.sec', { onclick: () => { Object.assign(S, defaultSettings()); apply(); this.settings(); } }, 'Restore defaults')));
  }
  controls() {
    const c = this.g.panels.sheet('controls', 'Controls', { small: true });
    c.append(h('div.keys', null, KEYS.flatMap(([k, t]) => [h('span', null, h('kbd', null, k)), h('span', null, t)])), h('p', { style: { color: 'var(--mut)' } }, 'A controller works too: left stick moves, right stick looks, X uses, Y gets in and out, triggers drive. On a touch screen buttons appear by themselves.'), this.back());
  }
  about() {
    const c = this.g.panels.sheet('about', 'About this town', { small: true });
    c.append(h('p', null, 'Streets, buildings, water, forests and hills follow open map and elevation data at a scale of one to one. The viaduct, the castle, the churches and the cliffs are modelled by hand from public descriptions.'),
      h('p', null, 'House fronts, interiors, fences, bus routes, shop stock and opening hours are approximations. All residents, their homes, the prices and the stories are invented.'),
      h('p', null, 'Map data © OpenStreetMap contributors, available under the Open Database License. Elevation from SRTM and Mapzen Terrain Tiles. Typeface: Barlow (SIL Open Font License).'), this.back());
  }

  // ---------------------------------------------------------------- journal
  journal(tab: 'missions' | 'work' | 'events' | 'people' | 'album' | 'you' = 'missions') {
    const g = this.g, S = g.S, M = g.missions, T = ['missions', 'work', 'events', 'people', 'album', 'you'] as const, w = g.worldPos();
    const c = g.panels.sheet('journal', 'Journal', { head: [g.panels.tabs(['Missions', 'Work', 'Events and sport', 'People', 'Album', 'You'], T.indexOf(tab), (i) => this.journal(T[i]))] });
    const go = (x: number, z: number, t: string, label = 'Show the way') => h('button.btn.sec', { onclick: () => { g.panels.close(); g.nav.set(x, z, t); } }, label), H = (t: string) => h('h5.hd', null, t);
    if (tab === 'missions') {
      const act = M.active();
      if (act.length) c.append(H('In progress'));
      for (const [d, m] of act) c.append(h('div.row', null, h('div.ic', null, d.main ? '📖' : '📌'), h('div', null, h('h5', null, d.title), h('p', null, M.line(d, m))), h('div.pr'), h('div', { style: { display: 'flex', gap: '6px' } }, h('button.btn', { disabled: S.tracked === d.id, onclick: () => { S.tracked = d.id; g.panels.close(); M.route(d, m); } }, S.tracked === d.id ? 'Followed' : 'Follow'), d.main ? null : h('button.btn.sec', { onclick: () => { M.drop(d.id); this.journal('missions'); } }, 'Drop'))));
      const off = M.offered();
      if (off.length) c.append(H('People who could use help'));
      for (const d of off) { const p = d.giver(); if (!p) continue; const q = M.spot(p); c.append(h('div.row', null, h('div.ic', null, d.main ? '📖' : '❗'), h('div', null, h('h5', null, d.title), h('p', null, `${d.tease} Talk to ${p.name}, ${p.job}, ${metres(Math.hypot(q.x - w.x, q.z - w.z))} away.`)), h('div.pr'), go(q.x, q.z, p.name))); }
      if (S.done.length) c.append(H('Finished'), h('p', null, S.done.map((id) => M.def(id)?.title).filter(Boolean).join(', ')));
    } else if (tab === 'work') {
      for (const j of JOBS) { const p = g.jobs.where(j.id); c.append(h('div.row', null, h('div.ic', null, j.icon), h('div', null, h('h5', null, j.title), h('p', null, `${j.text}${S.jobs[j.id] ? ` Shifts worked: ${Math.floor(S.jobs[j.id])}.` : ''}`)), h('div.pr', null, h('span', { style: { fontSize: '16px' } }, j.pay)), p ? go(p.x, p.z, p.name) : h('span'))); }
      if (g.jobs.on) c.append(h('p', null, h('button.btn.go', { onclick: () => { g.panels.close(); g.jobs.stop(); } }, 'End the current shift')));
    } else if (tab === 'events') {
      c.append(H('This week'));
      for (const e of g.happen.events) { const at = e.at(); c.append(h('div.row', null, h('div.ic', null, e.icon), h('div', null, h('h5', null, e.title, g.happen.live(e.id) ? h('span.now', null, 'now') : null), h('p', null, `${e.text} ${g.happen.when(e)}.`)), h('div.pr'), at ? go(at.x, at.z, e.title) : h('span'))); }
      c.append(H('Races'));
      for (const s of g.races.starts) { const b = S.best[`race:${s.def.id}`]; c.append(h('div.row', null, h('div.ic', null, s.def.kind === 'car' ? '🏎️' : s.def.kind === 'bike' ? '🚴' : '🏃'), h('div', null, h('h5', null, s.def.title), h('p', null, `${s.def.text} ${metres(s.pts[s.pts.length - 1].s)}. ${b ? `Your best: ${g.races.fmt(b)}.` : ''}`)), h('div.pr', null, huf(s.def.prize)), go(s.x, s.z, s.def.title))); }
      const n = (a: { x: number; z: number }[]) => [...a].sort((p, q) => Math.hypot(p.x - w.x, p.z - w.z) - Math.hypot(q.x - w.x, q.z - w.z))[0], P = g.props.pitches.filter((q) => q.goals.length);
      const A: [string, string, string, { x: number; z: number } | undefined][] = [['🎣', 'Fishing', `Rods are sold in hardware stores. Best carp: ${S.best['fish:ponty'] ?? '–'} kg.`, n(g.props.piers)], ['⚽', 'Penalties', `Best: ${S.best.penalties ?? 0} of 5.`, n(P.filter((q) => q.sport !== 'basketball'))], ['🏀', 'Hoops', `Best: ${S.best.hoops ?? 0} points.`, n(P.filter((q) => q.sport === 'basketball'))], ['🏊', 'Swimming', `Touch the four red buoys. Best: ${S.best.swim ?? '–'} s.`, n(g.play.areas)], ['🥾', 'Trail stamps', `${g.play.stamps()} of ${LANDMARKS.filter((l) => l.view).length} viewpoints stamped.`, n(LANDMARKS.filter((l) => l.view && !S.stats[`stamp:${l.id}`]))], ['🐝', 'Stone bees', `${S.coll.length} of ${g.play.bees.length} found. Residents who like you know where they hide.`, undefined], ['🧭', 'Landmarks', `${S.found.length} of ${LANDMARKS.length} discovered.`, n(LANDMARKS.filter((l) => !S.found.includes(l.id)))]];
      c.append(H('Any time'));
      for (const [i, t, p, at] of A) c.append(h('div.row', null, h('div.ic', null, i), h('div', null, h('h5', null, t), h('p', null, p)), h('div.pr'), at ? go(at.x, at.z, t) : h('span')));
    } else if (tab === 'people') {
      const L = Object.entries(S.rel).filter(([, r]) => r.met).sort((a, b) => b[1].v - a[1].v).slice(0, 80);
      if (!L.length) c.append(h('p.empty', null, 'You have not met anybody yet. Walk up to someone and press E.'));
      for (const [id, r] of L) { const p = g.town.byId.get(id); if (!p) continue; const s = g.town.at(p, S.day, S.hour), q = M.spot(p); c.append(h('div.row', null, h('div.ic', null, h('span', { style: { width: '26px', height: '26px', borderRadius: '50%', background: `#${p.look.top.toString(16).padStart(6, '0')}` } })), h('div', null, h('h5', null, p.name, h('span.now', { 'data-soft': 1 }, relLevel(r.v))), h('p', null, `${p.job}, ${p.age}. Likes ${p.hobby}. Right now ${s.label}.`)), h('div.pr', null, h('b.relbar', null, h('i', { style: { width: `${Math.max(2, r.v)}%` } }))), s.kind === 'away' ? h('span') : go(q.x, q.z, p.name))); }
    } else if (tab === 'album') {
      if (!S.photos.length) c.append(h('p.empty', null, 'Press C to take out your camera. Sights, animals, trains and people make good subjects.'));
      c.append(h('div.album', null, S.photos.map((p) => { const [k, id] = p.id.split(':'), name = k === 'place' ? LANDMARKS.find((l) => l.id === id)?.name : k === 'animal' ? id : k === 'train' ? 'Passing train' : 'Street portrait'; return h('figure', null, p.img ? h('img', { src: p.img, alt: name ?? '' }) : null, h('figcaption', null, name ?? '', h('b', null, String(p.score)))); })));
    } else {
      const st = S.stats, homes = Object.keys(S.homes).length, stat = (v: string | number, t: string) => h('div', null, h('b', null, String(v)), h('span', null, t));
      c.append(h('div.stat', null, stat(huf(S.money), 'cash'), stat(huf(S.bank), 'savings'), stat(huf(st.earned ?? 0), 'earned so far'), stat(S.vehicles.length, 'vehicles'), stat(homes, 'homes'), stat(`${Math.round(st.fitness ?? 0)}%`, 'fitness'), stat(`${((st.walked ?? 0) / 1000).toFixed(1)} km`, 'on foot'), stat(`${((st.driven ?? 0) / 1000).toFixed(1)} km`, 'driven'), stat(st.met ?? 0, 'people met'), stat(S.done.length, 'missions'), stat(Math.floor(st.shifts ?? 0), 'shifts'), stat(st.wins ?? 0, 'race wins')), H('Achievements'));
      for (const a of g.awards()) c.append(h('div.row', null, h('div.ic', { style: { opacity: a.v >= a.n ? '1' : '.35' } }, a.icon), h('div', null, h('h5', null, a.title), h('p', null, a.text)), h('div.pr', null, `${Math.min(a.n, Math.floor(a.v))} / ${a.n}`), h('span')));
      const log = g.life.log;
      if (log.length) c.append(H('Latest payments'), ...log.slice(0, 12).map((q) => h('p', { style: { margin: '2px 0', color: 'var(--mut)' } }, `${q.t}: ${q.why}, `, h('b', { style: { color: q.n > 0 ? 'var(--green)' : 'inherit' } }, huf(q.n)))));
    }
  }

  // ---------------------------------------------------------------- map
  private filter = 'all';
  map() {
    const g = this.g, w = g.worldPos(), wrap = h('div.mapwrap'), cv = h('canvas') as HTMLCanvasElement, ls = h('div.ls'), info = h('div.minfo');
    const c = g.panels.sheet('map', 'Map of Biatorbágy', { bare: true });
    const names: [string, string][] = [['all', 'Sights and tasks'], ['food', 'Food and drink'], ['shop', 'Shops'], ['car', 'Vehicles'], ['town', 'Town'], ['bus', 'Bus']], tabs = h('div.opt');
    const side = h('div.mapside', null, h('b', { style: { font: '700 23px/1 var(--cond)' } }, 'What are you looking for?'), tabs, ls, info);
    c.append(wrap);
    c.style.height = '100%';
    wrap.append(cv, h('div.attr', null, '© OpenStreetMap contributors'), side);
    let cx = w.x, cz = w.z, s = 0.42, marks: Marker[] = [], drag = false, moved = 0;
    const G: Record<string, PlaceCat[]> = { food: ['bakery', 'cafe', 'restaurant', 'pub', 'fastfood', 'grocery'], shop: ['clothes', 'hardware', 'florist', 'gifts', 'electronics', 'garden', 'petshop', 'pharmacy', 'beauty', 'tobacco'], car: ['garage', 'carwash', 'fuel', 'cardealer', 'bikes'], town: ['bank', 'post', 'townhall', 'library', 'culture', 'school', 'gym', 'church', 'hotel', 'doctor', 'stable'] };
    const pick = (x: number, z: number, label: string) => { g.nav.set(x, z, label); detail(); draw(); };
    const detail = () => {
      clear(info);
      const t = g.nav.target;
      if (!t) return void info.append(h('p', { style: { margin: '0', color: 'var(--mut)', fontSize: '14px' } }, 'Click the map or a name to set a route. Drag to move, wheel to zoom.'));
      const d = Math.hypot(t.x - w.x, t.z - w.z), fare = Math.round((900 + d * 0.9) / 100) * 100;
      info.append(h('p', { style: { margin: '0 0 7px' } }, h('b', null, t.label), `, ${metres(d)}`), h('div', { style: { display: 'flex', gap: '6px' } }, h('button.btn', { disabled: g.driving.active || g.indoor.inside || !!g.jobs?.on || !!g.races?.on || g.transit.riding || d < 150, onclick: () => { if (!g.life.spend(fare, 'Taxi')) return; g.panels.close(); g.cab(t.x, t.z, t.label); } }, `Taxi, ${huf(fare)}`), h('button.btn.sec', { onclick: () => { g.nav.clear(); detail(); draw(); } }, 'Clear')));
    };
    const fill = () => {
      tabs.replaceChildren(...names.map(([k, n]) => h(`button${this.filter === k ? '.on' : ''}` as 'button', { onclick: () => { this.filter = k; fill(); draw(); } }, n)));
      clear(ls);
      const base = g.markers.flatMap((f) => f());
      const row = (m: Marker, sub: string) => h('button', { onclick: () => { cx = m.x + (innerWidth > 760 ? 140 / s : 0); cz = m.z; pick(m.x, m.z, m.label ?? ''); } }, h('span', null, m.icon ?? ''), h('span', null, m.label ?? ''), h('small', null, sub)), dist = (m: { x: number; z: number }) => Math.hypot(m.x - w.x, m.z - w.z);
      if (this.filter === 'all') { const l: Marker[] = LANDMARKS.map((l) => ({ x: l.x, z: l.z, kind: 'landmark', icon: g.S.found.includes(l.id) ? '◆' : '◇', label: l.hu })); marks = [...base, ...l]; ls.append(...base.filter((m) => m.label).sort((a, b) => dist(a) - dist(b)).map((m) => row({ ...m, icon: m.icon ?? '▪' }, metres(dist(m)))), ...l.sort((a, b) => dist(a) - dist(b)).map((m) => row(m, metres(dist(m))))); }
      else if (this.filter === 'bus') { const seen = new Set<number>(), l: Marker[] = []; for (const L of g.traffic.lines) for (const q of L.stops) if (!seen.has(q.id)) { seen.add(q.id); const b = g.map.busStops[q.id]; l.push({ x: b.x, z: b.z, kind: 'bus', icon: '🚏', label: q.name }); } marks = l; ls.append(...l.sort((a, b) => dist(a) - dist(b)).map((m) => row(m, metres(dist(m))))); }
      else { const l = g.places.list.filter((p) => G[this.filter].includes(p.cat)).sort((a, b) => dist(a) - dist(b)).slice(0, 90); marks = l.map((p) => ({ x: p.x, z: p.z, kind: 'place', icon: CAT_INFO[p.cat].icon, label: p.name, color: isOpen(p, g.S.hour) ? '#2f7a46' : '#a39479' })); ls.append(...l.map((p, i) => row(marks[i], `${CAT_EN[p.cat]}${isOpen(p, g.S.hour) ? '' : ', closed'}`))); }
    };
    const draw = () => {
      const r = wrap.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      if (!r.width) return;
      cv.width = r.width * dpr;
      cv.height = r.height * dpr;
      const q = cv.getContext('2d')!;
      q.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.view.draw(q, r.width, r.height, cx, cz, s, true);
      const X = (x: number) => (x - cx) * s + r.width / 2, Z = (z: number) => (z - cz) * s + r.height / 2;
      if (g.nav.route) { q.strokeStyle = '#1c4d8c'; q.lineWidth = 5; q.lineJoin = 'round'; q.beginPath(); g.nav.route.forEach((p, i) => (i ? q.lineTo(X(p.x), Z(p.z)) : q.moveTo(X(p.x), Z(p.z)))); q.stroke(); }
      for (const m of marks) {
        const x = X(m.x), y = Z(m.z);
        if (x < -20 || y < -20 || x > r.width + 20 || y > r.height + 20) continue;
        if (m.kind === 'landmark') { q.fillStyle = g.S.found.length && m.icon === '◆' ? '#22261f' : '#6b6458'; q.beginPath(); q.moveTo(x, y - 6); q.lineTo(x + 6, y); q.lineTo(x, y + 6); q.lineTo(x - 6, y); q.fill(); if (s > 0.12) { q.font = '600 15px "Barlow Condensed",sans-serif'; q.textAlign = 'center'; q.lineWidth = 4; q.strokeStyle = 'rgba(250,247,236,.92)'; q.strokeText(m.label!, x, y - 11); q.fillStyle = '#22261f'; q.fillText(m.label!, x, y - 11); } }
        else drawMarker(q, x, y, m, 0.95);
      }
      if (g.nav.target) drawMarker(q, X(g.nav.target.x), Z(g.nav.target.z), { x: 0, z: 0, kind: 'waypoint' }, 1.25);
      q.save(); q.translate(X(w.x), Z(w.z)); q.rotate(Math.PI - g.player.heading); q.beginPath(); q.moveTo(0, -13); q.lineTo(9, 10); q.lineTo(0, 5); q.lineTo(-9, 10); q.closePath(); q.fillStyle = '#b5522f'; q.strokeStyle = '#fff'; q.lineWidth = 2.5; q.fill(); q.stroke(); q.restore();
    };
    cv.addEventListener('pointerdown', (e) => { drag = true; moved = 0; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => { if (!drag) return; moved += Math.abs(e.movementX) + Math.abs(e.movementY); cx -= e.movementX / s; cz -= e.movementY / s; draw(); });
    cv.addEventListener('pointerup', (e) => {
      drag = false;
      if (moved > 5) return;
      const r = cv.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / s + cx, z = (e.clientY - r.top - r.height / 2) / s + cz, m = marks.filter((m) => Math.hypot(m.x - x, m.z - z) * s < 13).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      if (m) pick(m.x, m.z, m.label ?? 'Marked place');
      else pick(x, z, g.idx.streetName(x, z) || 'Marked place');
    });
    wrap.addEventListener('wheel', (e) => { if ((e.target as HTMLElement).closest('.mapside')) return; e.preventDefault(); const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left - r.width / 2) / s, mz = (e.clientY - r.top - r.height / 2) / s, k = Math.exp(-e.deltaY * 0.0014), n = Math.min(3, Math.max(0.07, s * k)); cx += mx - (mx * s) / n; cz += mz - (mz * s) / n; s = n; draw(); }, { passive: false });
    if (innerWidth > 760) cx += 140 / s;
    fill();
    detail();
    requestAnimationFrame(draw);
    this.redraw = draw;
  }
  redraw: (() => void) | null = null;

  // ---------------------------------------------------------------- phone and homes
  phone() {
    const g = this.g, c = g.panels.sheet('phone', `${g.clock()}`, { small: true }), app = (i: string, t: string, f: () => void) => h('button', { onclick: f }, h('span', null, i), t), w = g.worldPos();
    const best = Object.entries(g.S.rel).filter(([, r]) => r.v >= 40).sort((a, b) => b[1].v - a[1].v).slice(0, 4);
    c.append(h('div.pick', null, app('🗺️', 'Map', () => this.map()), app('📓', 'Journal', () => this.journal()), app('🚗', 'My vehicles', () => g.garage.panel()), app('🏠', 'Homes', () => this.homes()), app('💼', 'Work', () => this.journal('work')), app('📅', 'Events', () => this.journal('events')), app('🖼️', 'Album', () => this.journal('album')), app('📷', 'Camera', () => { g.panels.close(); g.play.camera(true); })),
      h('h5.hd', null, 'Weather'), h('div.fore', null, g.weather.forecast().map((f) => h('div', null, h('small', null, `${WD[(f.day - 1) % 7]} ${String(f.hour).padStart(2, '0')}:00`), h('span', null, f.icon), h('small', null, f.label)))));
    if (best.length) c.append(h('h5.hd', null, 'Friends'), ...best.map(([id]) => { const p = g.town.byId.get(id)!, q = g.missions.spot(p), at = g.town.at(p, g.S.day, g.S.hour); return h('div.row', null, h('div.ic', null, '📞'), h('div', null, h('h5', null, p.name), h('p', null, `“${at.kind === 'home' ? 'I am at home, come over!' : at.kind === 'away' ? 'Still in the city, sorry.' : `I am ${at.label}.`}”`)), h('div.pr', null, metres(Math.hypot(q.x - w.x, q.z - w.z))), at.kind === 'away' ? h('span') : h('button.btn.sec', { onclick: () => { g.panels.close(); g.nav.set(q.x, q.z, p.name); } }, 'Meet')); }));
  }
  homes() {
    const g = this.g, c = g.panels.sheet('homes', 'Homes in Biatorbágy'), w = g.worldPos();
    for (const p of [...g.estate.list].sort((a, b) => (g.S.homes[b.id] ? 1 : 0) - (g.S.homes[a.id] ? 1 : 0) || a.price - b.price)) {
      const t = g.S.homes[p.id];
      c.append(h('div.row', null, h('div.ic', null, t ? '🔑' : '🏠'), h('div', null, h('h5', null, p.title, t ? h('span.now', null, { own: 'yours', rent: 'rented', let: 'let' }[t.how]) : null), h('p', null, `${p.area}, ${Math.round(p.b.area)} m². ${p.text} ${metres(Math.hypot(p.b.doorX - w.x, p.b.doorZ - w.z))} away.`)), h('div.pr', null, huf(p.price), h('small', { style: { display: 'block', font: '400 14px var(--body)', color: 'var(--mut)' } }, `or ${huf(p.rent)} a day`)), h('button.btn.sec', { onclick: () => { g.panels.close(); g.nav.set(p.b.doorX, p.b.doorZ, p.title); } }, 'Show the way')));
    }
  }
}
