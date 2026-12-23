import * as THREE from 'three';
import { CameraRig } from '../core/camera';
import { bus } from '../core/events';
import { Input } from '../core/input';
import { clamp, damp } from '../core/math';
import { Wildlife } from '../entities/animals';
import { Character } from '../entities/character';
import { Player } from '../entities/player';
import { type Obstacle, Traffic } from '../entities/traffic';
import { SPECS, type VKind } from '../entities/vehicle-models';
import { Vehicle, VehicleSystem } from '../entities/vehicles';
import { type Actor, Crowd } from '../npc/crowd';
import { type Person, Town } from '../npc/people';
import { Dialog, type Node_, type Speaker } from '../ui/dialog';
import { clock, huf } from '../ui/dom';
import { Hud, type Prompt } from '../ui/hud';
import { Labels } from '../ui/labels';
import { type Marker, MapView } from '../ui/mapview';
import { talk } from '../npc/dialogue';
import { Menus } from '../ui/menus';
import { Touch } from '../ui/touch';
import { Panels } from '../ui/panels';
import { Buildings } from '../world/buildings';
import { GroundPainter, groundUniforms, makeDetailTexture } from '../world/ground';
import { WorldIndex } from '../world/index';
import type { Spot } from '../world/interior';
import { LANDMARKS, Landmarks } from '../world/landmarks';
import { type Building, MapData } from '../world/mapdata';
import { Places } from '../world/places';
import { type Item, Props, type Seat } from '../world/props';
import { Roads } from '../world/roads';
import { Router } from '../world/router';
import { Precipitation, Sky, type Weather } from '../world/sky';
import { Surfaces } from '../world/surfaces';
import { Terrain } from '../world/terrain';
import { vegUniforms, Vegetation } from '../world/vegetation';
import { Pace } from '../core/pace';
import { WaterSystem } from '../world/water';
import { Driving } from './driving';
import { Estate } from './estate';
import { Garage } from './garage';
import { Happenings } from './happenings';
import { Indoor } from './indoor';
import { type Act, Interact } from './interact';
import { type ItemDef, ITEMS } from './items';
import { Jobs } from './jobs';
import { Life } from './life';
import { Missions } from './missions';
import { Nav } from './nav';
import { Play } from './play';
import { Races } from './races';
import { newSave, readSettings, type SaveData, writeSlot } from './state';
import { Transit } from './transit';
import { Audio } from '../audio/audio';
import { WeatherSystem } from './weather';

const tick = () => new Promise((r) => setTimeout(r));
export const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.12, 26000);
  map = new MapData();
  events = bus;
  input: Input;
  S: SaveData = newSave();
  settings = readSettings();
  // world
  idx!: WorldIndex; surf!: Surfaces; terrain!: Terrain; water!: WaterSystem; sky!: Sky; precip!: Precipitation; roads!: Roads; bld!: Buildings; lm!: Landmarks; veg!: Vegetation; places!: Places; props!: Props; router!: Router;
  // actors
  player!: Player; rig!: CameraRig; vehicles!: VehicleSystem; traffic!: Traffic; town!: Town; crowd!: Crowd; wild!: Wildlife;
  // systems
  driving!: Driving; indoor!: Indoor; transit!: Transit; life!: Life; nav!: Nav; act!: Interact; weather = new WeatherSystem(this);
  estate!: Estate; garage!: Garage; jobs!: Jobs; play!: Play; races!: Races; missions!: Missions; happen!: Happenings;
  // interface
  view!: MapView; hud!: Hud; dialog!: Dialog; panels!: Panels; menus!: Menus; labels!: Labels;
  audio?: Audio;
  private touch!: Touch;
  itemUse(id: string) { return this.play.itemUse(id); }
  hintCollectible() { return this.play.hint(); }
  /** set by the camera activity: receives the next rendered picture */
  shoot: ((img: string) => void) | null = null;

  wx: Weather = { cloud: 0.35, rain: 0, fog: 0, wind: 0.3, snow: 0 };
  weatherLabel = '';
  companion: Actor | null = null;
  preview = false;
  playing = false;
  paused = false;
  manual = false;
  debugCam: number[] | null = null; // [x,y,z, tx,ty,tz] used by screenshot tooling
  markers: (() => Marker[])[] = [];
  updaters: ((dt: number, hours: number) => void)[] = [];
  private timers: { t: number; fn: () => void }[] = [];
  private seat: Seat | null = null;
  private swingT: { it: Item; t: number } | null = null;
  private frame = 0;
  private street = '';
  private mk: Marker[] = [];
  private prev = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.input = new Input(canvas);
  }

  async boot(progress: (f: number, l: string) => void) {
    await this.map.load('./map/', progress);
    const { map, scene } = this;
    this.idx = new WorldIndex(map);
    this.surf = new Surfaces(map);
    this.router = new Router(map, this.idx);
    progress(0.78, 'Painting fields and forests');
    await tick();
    groundUniforms.uDetail.value = makeDetailTexture();
    const painter = new GroundPainter(map, this.idx);
    this.terrain = new Terrain(map, painter, painter.worldTexture());
    this.roads = new Roads(map, this.idx, this.surf);
    this.places = new Places(map, this.idx);
    progress(0.83, 'Placing benches, lamps and bus stops');
    await tick();
    this.props = new Props(map, this.idx, this.surf, this.places);
    this.veg = new Vegetation(map, this.idx, this.surf, this.renderer);
    this.terrain.listeners.push(this.roads, this.props, this.veg);
    this.water = new WaterSystem(map);
    scene.add(this.terrain.group, this.roads.group, this.roads.buildBridges(), this.props.group, this.veg.group, this.water.group);
    progress(0.88, 'Building the town');
    await tick();
    this.bld = new Buildings(map, this.surf);
    await this.bld.build();
    this.lm = new Landmarks(map, this.surf, this.bld);
    this.lm.build();
    scene.add(this.bld.group, this.lm.group);
    this.sky = new Sky(scene, 2048);
    this.precip = new Precipitation(scene);
    this.player = new Player(map, this.surf, this.water);
    scene.add(this.player.ch.root);
    this.rig = new CameraRig(this.camera, map, this.surf);
    progress(0.94, 'Waking up the residents');
    await tick();
    this.vehicles = new VehicleSystem(map, this.idx, this.surf);
    this.traffic = new Traffic(map, this.idx, this.surf, this.vehicles, this.router);
    this.traffic.buildLines();
    this.traffic.addTrains(this.lm.railRoutes(), { x: 829, z: -658 });
    this.town = new Town(map, this.idx, this.places, this.props);
    this.crowd = new Crowd(this.town, map, this.idx, this.surf, this.router, this.places, this.props);
    this.wild = new Wildlife(map, this.water);
    scene.add(this.vehicles.group, this.traffic.group, this.crowd.group, this.wild.group);
    this.driving = new Driving(this);
    this.indoor = new Indoor(this);
    this.transit = new Transit(this);
    this.life = new Life(this);
    this.nav = new Nav(this);
    this.act = new Interact(this);
    this.view = new MapView(map, this.idx);
    const ui = document.getElementById('ui')!;
    this.labels = new Labels(ui);
    this.hud = new Hud(ui, this.view);
    this.dialog = new Dialog(ui);
    this.panels = new Panels(this, ui);
    this.menus = new Menus(this, ui);
    this.estate = new Estate(this);
    this.garage = new Garage(this);
    this.jobs = new Jobs(this);
    this.play = new Play(this);
    this.races = new Races(this);
    this.missions = new Missions(this);
    this.happen = new Happenings(this);
    this.wire();
    this.placeFleet();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.audio = new Audio(this);
    this.touch = new Touch(this, ui);
    this.hud.onPrompt = (k) => this.input.press(k === 'E' ? 'interact' : k === 'X' ? 'sit' : 'vehicle');
    this.applySettings();
    if (new URLSearchParams(location.search).has('play')) this.begin();
    else this.menus.main();
    let last = performance.now();
    this.renderer.setAnimationLoop((t) => {
      const real = (t - last) / 1000, dt = clamp(real, 0, 0.05);
      last = t;
      if (this.settings.adapt && !this.manual && document.visibilityState === 'visible' && this.pace.feed(real)) this.resize();
      if (!this.manual) this.step(dt);
    });
  }
  private wire() {
    this.crowd.onSay = (a, text, s) => this.labels.say(a, text, () => (this.crowd.list.includes(a) ? a.pos.clone().setY(a.pos.y + (a.seat >= 0 ? 1.5 : 2.02) * a.ch.scale) : null), s);
    this.crowd.onHit = (a) => {
      this.life.befriend(a.p.id, -12);
      this.life.stat('scares');
      if (this.once(`fine${Math.floor(this.S.hour)}`)) { this.life.spend(8000, 'Reckless driving fine', true); this.hud.toast('Reckless driving: 8 000 Ft fine. People jump aside, but they remember.', 'bad'); }
    };
    this.crowd.bus = (x, z) => { const b = this.traffic.buses.find((q) => q.veh.mesh.visible && q.bus!.dwell > 2 && Math.hypot(q.veh.pos.x - x, q.veh.pos.z - z) < 13); if (!b) return null; const [dx, dz] = b.veh.local(-1.3, b.veh.spec.L / 2 - 1); return { x: dx, z: dz }; };
    for (const e of ['slept', 'property', 'vehicle', 'mission:done', 'job:done']) bus.on(e, () => this.playing && this.later(1.5, () => !this.indoor.inside && this.save('auto')));
    bus.on('slept', () => this.weather.snap());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing && !this.races.on) this.save('auto'); });
    bus.on('drive:start', (v: Vehicle) => {
      v.onHit = (n) => { this.rig.shake = Math.min(1, n / 14); this.audio?.crash(n); if (n > 3) this.jobs.bump(); };
      const a = this.companion;
      if (a) { this.companionId = v.spec.seats > 1 && a.pos.distanceTo(this.player.pos) < 16 ? a.p.id : ''; if (!this.companionId) this.crowd.say(a, 'See you later!'); this.crowd.remove(a); this.companion = null; if (this.companionId) this.crowd.busy.add(a.p.id); }
    });
    bus.on('drive:end', () => {
      if (!this.companionId) return;
      const p = this.town.byId.get(this.companionId)!, s = this.town.at(p, this.S.day, this.S.hour);
      this.crowd.busy.delete(p.id);
      const a = (this.crowd as any).make(p, { ...s, kind: 'patrol' }, this.player.pos.x + 1.4, this.player.pos.z + 0.6, this.player.heading) as Actor;
      a.mode = 'follow';
      this.companion = a;
      this.companionId = '';
    });
  }
  private companionId = '';

  // --------------------------------------------------------------------------------- starting, saving, loading
  /** Clears everything that belongs to the running life and takes over another save state. */
  fresh(d: SaveData) {
    this.panels.close(true);
    this.dialog.close();
    this.timers = [];
    this.shoot = null;
    this.races.stop();
    this.play.quit();
    this.happen.end();
    this.jobs.abort();
    this.companionId = '';
    if (this.transit.riding) this.transit.off();
    this.driving.drop();
    this.indoor.abort();
    this.standUp();
    this.companion = null;
    this.companionId = '';
    this.crowd.clear();
    this.crowd.busy.clear();
    this.crowd.hidden.clear();
    this.nav.clear();
    this.player.frozen = false;
    this.player.mode = 'foot';
    this.player.ch.anim = 'move';
    for (const v of this.vehicles.list.filter((q) => q.owner === 'share' || q.owner === 'mission')) this.vehicles.remove(v);
    this.life.log = [];
    this.hud.clearNews();
    this.shareDue = 0;
    this.menuMode(false);
    this.S = d;
    this.player.ch.setLook(d.look);
    this.player.ch.root.visible = true;
    this.weather.snap();
    this.teleport(d.x, d.z, d.h);
    this.placeFleet();
  }
  /** Puts the current save state into the world. */
  begin() {
    const S = this.S;
    this.menuMode(false);
    this.player.ch.setLook(S.look);
    this.playing = true;
    this.garage.restore();
    this.estate.signs();
    this.play.refreshBees();
    this.applySettings();
    this.weather.snap();
    this.teleport(S.x, S.z, S.h);
    const v = S.inVehicle ? this.garage.live.get(S.inVehicle) : null;
    if (v) { this.driving.seat(v); this.events.emit('drive:start', v); }
    this.hud.show(true);
    this.pause(false);
  }
  /** first minutes of a new life */
  intro() {
    this.missions.accept(this.missions.def('start')!);
    this.hud.banner(`Isten hozott, ${this.S.name}!`, 'You have a little money and a whole town. What you do with it is your choice.', 'p', 7500);
    this.later(9, () => this.hud.toast('W A S D to walk, Shift to run, mouse to look, E to use things.', 'info', 8000));
    this.later(26, () => this.hud.toast('M opens the map, J the journal, P your phone.', 'info', 8000));
    this.save('auto');
  }
  save(slot: string): boolean {
    const S = this.S, w = this.worldPos(), v = this.driving.phase === 'driving' ? this.driving.v : null;
    this.garage.store();
    (S.x = w.x), (S.z = w.z), (S.h = this.player.heading);
    S.inVehicle = v?.owner === 'player' ? v.key : undefined;
    this.saveT = 0;
    const ok = writeSlot(slot, S);
    if (!ok && slot !== 'auto') this.hud.toast('Your browser does not allow saving here. Progress lasts until you close the page.', 'warn', 7000);
    return ok;
  }
  private saveT = 0;
  private autosave(dt: number) {
    if ((this.saveT += dt) < 90 || this.races.on || this.play.busy || this.indoor.inside || this.driving.active && this.driving.phase !== 'driving') return;
    this.save('auto');
  }
  /** Title screen: the camera circles the viaduct while the town goes on living. */
  inMenu = false;
  private menuT = 0;
  menuMode(on: boolean) {
    if (on === this.inMenu) return;
    this.inMenu = on;
    this.player.ch.root.visible = !on;
    this.weather.force = on ? 'fair' : null;
    if (!on) return;
    this.fresh2();
    this.playing = false;
    this.paused = false;
    this.hud.show(false);
    this.refreshInput();
    const l = LANDMARKS.find((q) => q.id === 'viaduct')!;
    this.S = { ...newSave(), hour: 18.2, x: l.x, z: l.z };
    this.weather.snap();
    this.teleport(l.x + 30, l.z - 60);
  }
  private fresh2() { const m = this.inMenu; this.inMenu = false; this.fresh(newSave()); this.inMenu = m; this.player.ch.root.visible = false; }
  applySettings() {
    const s = this.settings, i = this.input;
    i.sensitivity = s.sens;
    i.invertY = s.invertY;
    this.rig.fov = s.fov;
    this.traffic.target = Math.round(24 * s.traffic);
    this.crowd.target = Math.round(26 * s.people);
    const sh = { low: 1024, medium: 1536, high: 2048, ultra: 4096 }[s.quality], L = this.sky.sun.shadow;
    if (L.mapSize.x !== sh) { L.mapSize.set(sh, sh); L.map?.dispose(); L.map = null; }
    vegUniforms.uNear.value = { low: 30, medium: 46, high: 58, ultra: 58 }[s.quality];
    this.veg.grassOn = s.quality !== 'low';
    this.veg.refresh();
    this.vehicles.setRange({ low: 95, medium: 150, high: 230, ultra: 230 }[s.quality]);
    this.reach = { low: 1100, medium: 2600, high: 1e9, ultra: 1e9 }[s.quality];
    this.trimAt = 0;
    this.pace.reset();
    this.sky.setShadowRange({ low: 48, medium: 70, high: 85, ultra: 120 }[s.quality]);
    this.audio?.volume(s.volume, s.music);
    this.resize();
  }
  /** a paid ride to any place on the map */
  cab(x: number, z: number, label: string) {
    const n = this.idx.nearestEdge(x, z, (e) => e.cls >= 4 && e.cls <= 12, 400), w = this.worldPos(), d = Math.hypot(x - w.x, z - w.z);
    this.player.frozen = true;
    this.hud.fade(true, `By taxi to ${label}`);
    this.later(1.1, () => {
      this.advance(d / 26000 + 0.05);
      this.player.frozen = false;
      const q = n && Math.hypot(n.x - x, n.z - z) < 160 ? { x: n.x + (x - n.x) * Math.min(1, 4 / Math.max(4, Math.hypot(x - n.x, z - n.z))), z: n.z + (z - n.z) * Math.min(1, 4 / Math.max(4, Math.hypot(x - n.x, z - n.z))) } : { x, z };
      this.surf.resolve(q, 0.4, this.map.height(q.x, q.z) + 0.2, this.map.height(q.x, q.z) + 1.6);
      this.teleport(q.x, q.z, Math.atan2(x - q.x, z - q.z));
      this.hud.fade(false);
      this.life.stat('cabs');
    });
  }
  awards() {
    const S = this.S, s = S.stats, n = (k: string) => s[k] ?? 0, A = (icon: string, title: string, text: string, v: number, m: number) => ({ icon, title, text, v, n: m });
    return [
      A('🧭', 'Local', 'Discover every landmark.', S.found.length, LANDMARKS.length), A('🥾', 'Trail walker', 'Stamp every viewpoint.', this.play.stamps(), LANDMARKS.filter((l) => l.view).length), A('🐝', 'Beekeeper', 'Find all stone bees.', S.coll.length, this.play.bees.length),
      A('🤝', 'Good neighbour', 'Meet fifty residents.', Object.values(S.rel).filter((r) => r.met).length, 50), A('💛', 'Close circle', 'Win five close friends.', Object.values(S.rel).filter((r) => r.v >= 75).length, 5), A('💼', 'All-rounder', 'Work in every job.', Object.keys(S.jobs).length, 7),
      A('🏠', 'Homeowner', 'Buy a home.', Object.values(S.homes).filter((h) => h.how !== 'rent').length, 1), A('🏎️', 'Collector', 'Own four vehicles.', S.vehicles.length, 4), A('🏁', 'Unbeaten', 'Win every race.', this.races.starts.filter((r) => s[`won:${r.def.id}`]).length, this.races.starts.length),
      A('🎣', 'Patient angler', 'Land twenty fish.', n('fish'), 20), A('📷', 'Press card', 'Fill the album with fifteen subjects.', S.photos.length, 15), A('🚶', 'On your own feet', 'Walk forty kilometres.', n('walked') / 1000, 40), A('🎻', 'Always there', 'Take part in five town events.', n('events'), 5), A('📖', 'The fourth key', 'Finish the main story.', S.done.includes('main') ? 1 : 0, 1),
    ];
  }

  // --------------------------------------------------------------------------------- small helpers
  fmt = huf;
  clock(h = this.S.hour) { return clock(h); }
  get weekday() { return (this.S.day - 1) % 7; }
  get night() { return this.sky.night; }
  /** position in the town, also while inside a building */
  worldPos(): { x: number; z: number } { return this.indoor.inside ? this.indoor.outside : this.player.pos; }
  later(t: number, fn: () => void) { this.timers.push({ t, fn }); }
  /** true only the first time per day for a key */
  once(key: string): boolean { const k = `day:${key}`; if (this.S.stats[k] === this.S.day) return false; this.S.stats[k] = this.S.day; return true; }
  pause(on: boolean) {
    this.paused = on;
    this.refreshInput();
  }
  refreshInput() {
    const on = this.playing && !this.paused && !this.dialog.open && !this.panels.open;
    if (!on && this.input.enabled) (this.input.enabled = false), this.input.unlock();
    else if (on && !this.input.enabled) { this.input.enabled = true; this.input.endFrame(); if (navigator.userActivation?.isActive && matchMedia('(pointer: fine)').matches) this.input.lock(); }
  }
  startDialog(who: Speaker, node: Node_, done?: () => void, p?: Person, a?: Actor) {
    this.dialog.start(who, node, () => { done?.(); this.refreshInput(); });
    this.refreshInput();
    this.dialog.onSpeak = () => { if (p) this.audio?.voice(p); };
    if (p) this.audio?.voice(p);
    if (a) { a.ch.anim = a.seat >= 0 ? 'sit' : 'talk'; this.player.heading = Math.atan2(a.pos.x - this.player.pos.x, a.pos.z - this.player.pos.z); }
    if (p) this.events.emit('talk', p);
  }
  quickFood(): ItemDef | null { const S = this.S.inv; let b: ItemDef | null = null; for (const i in S) { const d = ITEMS[i]; if (d && (d.kind === 'food' || d.kind === 'drink') && (!b || (d.hunger ?? 0) > (b.hunger ?? 0))) b = d; } return b; }

  /** Moves the player anywhere and streams the surroundings in before the next frame. */
  teleport(x: number, z: number, h = 0, y?: number) {
    this.player.teleport(x, z, y, h);
    this.rig.snap(this.player.pos, h);
    this.terrain.warm(x, z);
    this.traffic.hour = this.S.hour;
    this.traffic.prefill(this.player.pos);
    this.crowd.prefill(this.env());
  }
  private env() {
    const p = this.player, v = this.driving.phase === 'driving' ? this.driving.v : null;
    return { p: p.pos, heading: p.heading, view: { x: Math.sin(this.rig.yaw), z: Math.cos(this.rig.yaw) }, day: this.S.day, hour: this.S.hour, rain: this.wx.rain, night: this.sky.night, onFoot: p.mode === 'foot', speed: p.speed, car: v ? { x: v.pos.x, z: v.pos.z, vx: v.vel.x, vz: v.vel.z, w: v.spec.W } : null, rel: (id: string) => this.life.relOf(id) };
  }

  /** Closest marked parking space, cleared of parked cars. */
  parkingNear(x: number, z: number, min = 0): { x: number; z: number; a: number } {
    let b = null as { x: number; z: number; a: number } | null, bd = 1e12;
    for (const s of this.map.f.spots) {
      const px = s[0] / 10, pz = s[1] / 10, d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd && d >= min * min && !this.vehicles.list.some((v) => Math.hypot(v.pos.x - px, v.pos.z - pz) < 3)) (bd = d), (b = { x: px, z: pz, a: (s[2] * Math.PI) / 180 });
    }
    this.vehicles.clear(b!.x, b!.z, 2.2);
    return b!;
  }
  spawnVehicle(kind: VKind, x: number, z: number, a: number, owner: Vehicle['owner'], paint?: number): Vehicle {
    const v = new Vehicle(kind, paint);
    v.owner = owner;
    v.place(x, z, a, this.surf);
    return this.vehicles.add(v);
  }
  /** Car-share vehicles that anyone can use from the first minute. */
  private placeFleet() {
    const st: [number, number, VKind[]][] = [
      [-10, 40, ['hatch', 'suv', 'scooter', 'bicycle', 'bicycle']], [-1170, 985, ['hatch', 'scooter', 'bicycle']], [822, -640, ['sedan', 'scooter', 'bicycle']], [1000, 80, ['van', 'hatch']],
      [540, 330, ['bicycle', 'mtb', 'mtb']], [1500, 1010, ['mtb', 'suv', 'bicycle']], [-600, 3900, ['hatch', 'bicycle']], [4850, 1050, ['sports', 'sedan']], [-440, -2300, ['moto', 'sedan']], [-1500, 1250, ['bicycle']], [560, 2700, ['mtb']],
    ];
    for (const [x, z, k] of st) k.forEach((kind) => {
      const p = this.parkingNear(x, z), bike = SPECS[kind].cls === 'bike', v = this.spawnVehicle(kind, p.x, p.z, p.a, 'share', bike ? 0x3a7f4a : 0xf0f0ee);
      v.fuel *= 0.8;
    });
  }
  /** what a resident has to say right now, with everything the player can ask */
  conversation(p: Person) { return talk(this, p, true); }
  /** people in front of the car hear the horn */
  private horn(v: Vehicle) {
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    for (const a of this.crowd.list) {
      const dx = a.pos.x - v.pos.x, dz = a.pos.z - v.pos.z, d = dx * fx + dz * fz;
      if (d < 0 || d > 16 || Math.abs(dx * fz - dz * fx) > 5) continue;
      if (Math.random() < 0.6) this.crowd.say(a, ['Jó, jó, megyek már!', 'No need to honk!', 'Türelem!', 'Hé!'][a.p.n % 4]);
      if (a.seat < 0) a.ch.play('wave', 0.9);
      return;
    }
  }
  private keys() {
    const i = this.input, M = this.menus;
    if (this.races.on || this.play.busy) {
      if (i.hit('pause')) { if (this.races.on) this.races.stop('You left the race.'); else this.play.quit(); }
      return;
    }
    if (i.hit('pause')) M.pause();
    else if (i.hit('map')) M.map();
    else if (i.hit('journal')) M.journal();
    else if (i.hit('inventory')) this.panels.inventory();
    else if (i.hit('garage')) this.garage.panel();
    else if (i.hit('phone')) M.phone();
    else if (i.hit('wave') && this.player.mode === 'foot') {
      this.player.ch.play('wave', 1.6);
      const p = this.player.pos, a = this.crowd.nearest(p.x, p.z, 9);
      if (a && a.mode !== 'dodge') { a.ch.play('wave', 1.5); this.crowd.say(a, 'Szia!', 2); if (this.once(`wave:${a.p.id}`)) this.life.befriend(a.p.id, 1); }
    }
  }

  // --------------------------------------------------------------------------------- things the player does
  sitDown(s: Seat) {
    const p = this.player;
    this.seat = s;
    s.used = true;
    p.mode = 'seat';
    p.pos.set(s.x, s.y - 0.45, s.z);
    p.heading = s.a;
    p.ch.anim = 'sit';
    p.speed = p.ch.speed = 0;
    p.sync();
    this.life.stat('sat');
    this.events.emit('sit', s);
  }
  standUp() {
    const p = this.player, s = this.seat;
    if (this.swingT) { const it = this.swingT.it; this.swingT = null; p.mode = 'foot'; p.ch.anim = 'move'; p.teleport(it.x + Math.sin(it.a) * 1.6, it.z + Math.cos(it.a) * 1.6, undefined, it.a); return; }
    if (!s) return;
    s.used = false;
    this.seat = null;
    p.mode = 'foot';
    p.ch.anim = 'move';
    p.teleport(s.x + Math.sin(s.a) * 0.6, s.z + Math.cos(s.a) * 0.6, this.surf.ground(s.x + Math.sin(s.a) * 0.6, s.z + Math.cos(s.a) * 0.6, s.y + 0.3), s.a);
  }
  swing(it: Item) { this.swingT = { it, t: 0 }; this.player.mode = 'seat'; this.player.ch.anim = 'sit'; this.player.heading = it.a; this.life.feel(0, 0, 0.05); this.life.stat('swing'); }
  readBoard() {
    const w = this.worldPos(), l = [...LANDMARKS].sort((a, b) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(b.x - w.x, b.z - w.z)).slice(0, 3);
    this.panels.text('Trail board', ...l.map((q) => `${q.hu} (${Math.round(Math.hypot(q.x - w.x, q.z - w.z) / 10) * 10} m). ${q.info}`));
    this.life.stat('boards');
    this.events.emit('board', null);
  }
  /** A short scripted pause: fades or animates, lets game time pass, then continues. */
  routine(text: string, hours: number, done: () => void, kind = '') {
    const p = this.player, move = kind === 'run' || kind === 'lift' || kind === 'exercise' || kind === 'piano', T = move ? 2.6 : 1.25;
    p.frozen = true;
    if (kind === 'run') { p.mode = 'seat'; p.ch.anim = 'move'; p.ch.speed = 3.4; }
    else if (kind === 'lift') { p.mode = 'seat'; p.ch.anim = 'exercise'; }
    else if (kind === 'exercise') { p.mode = 'seat'; p.ch.anim = 'exercise'; }
    else if (kind === 'piano') { p.mode = 'seat'; p.ch.anim = 'work'; this.audio?.piano(); }
    else this.hud.fade(true, text);
    this.later(T, () => {
      this.advance(hours);
      this.hud.fade(false);
      p.frozen = false;
      if (move) { p.mode = this.indoor.inside ? 'interior' : 'foot'; p.ch.anim = 'move'; p.ch.speed = 0; if (this.indoor.inside) { const q = { x: p.pos.x, z: p.pos.z }; this.indoor.room!.resolve(q, 0.28); p.teleport(q.x, q.z, 0); } }
      done();
    });
  }
  sleep(s: Spot) {
    const S = this.S, p = this.player, h = S.hour, hrs = h >= 19 || h < 4.5 ? (h >= 19 ? 31 - h : 7 - h) : 3;
    p.frozen = true;
    p.mode = 'seat';
    p.pos.set(s.x + Math.sin(s.a) * 0.75, 0.5, s.z + Math.cos(s.a) * 0.75);
    p.heading = s.a;
    p.ch.anim = 'sleep';
    p.ch.speed = 0;
    p.sync();
    this.later(1.6, () => this.hud.fade(true, hrs > 4 ? 'Good night' : 'A short nap'));
    this.later(3, () => {
      this.advance(hrs);
      S.energy = Math.min(1, S.energy + hrs * 0.14);
      S.hunger = Math.max(0.25, S.hunger - hrs * 0.02);
      S.comfort = Math.min(1, S.comfort + 0.05 * hrs);
      this.hud.fade(false);
      p.frozen = false;
      p.mode = 'interior';
      p.ch.anim = 'move';
      const q = { x: s.x + 1.3, z: s.z };
      this.indoor.room!.resolve(q, 0.28);
      p.teleport(q.x, q.z, 0, s.a);
      this.life.stat('slept');
      this.hud.banner(`${WEEK[this.weekday]}, day ${S.day}`, this.weatherLabel, 'k', 3200);
      this.events.emit('slept', hrs);
    });
  }
  /** Moves the clock; handles midnight. */
  advance(hours: number) {
    const S = this.S;
    S.hour += hours;
    while (S.hour >= 24) {
      S.hour -= 24;
      S.day++;
      S.doy = (S.doy % 365) + 1;
      S.bank = Math.round(S.bank * 1.004);
      this.crowd.hidden.clear();
      this.events.emit('day', S.day);
    }
    if (hours > 0.05) this.events.emit('time', hours);
  }

  private pace = new Pace();
  private reach = 1e9;
  private trimAt = 0;
  /** far houses, fences and street furniture are left out on the lower graphics settings */
  private trim(x: number, z: number) {
    if (this.trimAt-- > 0) return;
    this.trimAt = 20;
    for (const [group, r] of [[this.bld.group, this.reach], [this.props.group, this.reach * 0.5]] as const)
      for (const o of group.children as THREE.Mesh[]) {
        if (!o.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || !o.geometry.attributes.position) continue;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const b = o.geometry.boundingSphere!;
        if (b.radius < 1500 && Math.hypot(b.center.x + o.position.x - x, b.center.z + o.position.z - z) - b.radius > r) o.layers.disableAll(); else o.layers.enable(0);
      }
  }
  resize() {
    const q = { low: 0.75, medium: 1, high: 1.35, ultra: 2 }[this.settings.quality];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio * (q < 1 ? q : 1), Math.max(q, 1)) * (this.settings.adapt ? this.pace.scale : 1));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // --------------------------------------------------------------------------------- main loop
  private interact() {
    if (this.paused || this.dialog.open || this.play.busy) { this.hud.prompts([]); this.labels.setTag(null); return; }
    const best: Partial<Record<Act['key'], Act>> = {};
    for (const a of this.act.collect()) if (!best[a.key] || a.d < best[a.key]!.d) best[a.key] = a;
    const list: Prompt[] = [];
    for (const k of ['E', 'X', 'F'] as const) { const a = best[k]; if (a) list.push({ key: k, label: a.label, sub: a.sub }); }
    this.hud.prompts(list);
    const hit = this.input.hit('interact') ? best.E : this.input.hit('sit') ? best.X : this.input.hit('vehicle') ? best.F : undefined;
    hit?.run();
    // name tag of the person in focus
    const p = this.player, a = !this.indoor.inside && p.mode === 'foot' ? this.crowd.nearest(p.pos.x, p.pos.z, 3) : null;
    if (a && this.settings.labels && this.S.rel[a.p.id]?.met) this.labels.setTag(a.p.name, a.p.job, a.pos.clone().setY(a.pos.y + 1.98 * a.ch.scale - (a.seat >= 0 ? 0.5 : 0)));
    else this.labels.setTag(null);
  }

  step(dt: number, draw = true) {
    this.frame++;
    const inp = this.input;
    inp.poll(dt);
    for (const t of [...this.timers]) if ((t.t -= dt) <= 0) (this.timers = this.timers.filter((q) => q !== t)), t.fn();
    if (this.playing && !this.paused) this.simulate(dt);
    else if (this.preview) this.player.ch.update(dt);
    else if (this.inMenu) this.idle(dt);
    this.present(dt, draw);
    this.audio?.update(dt);
    this.touch.update();
    inp.endFrame();
  }
  private simulate(dt: number) {
    const p = this.player, inp = this.input, S = this.S, hours = (dt * 24) / (this.settings.dayMinutes * 60);
    S.played += dt;
    this.advance(hours);
    if (inp.hit('camera')) this.rig.view = (this.rig.view + 1) % 4;
    this.keys();
    if (this.paused) return;
    if (inp.hit('horn') && this.driving.phase === 'driving') this.horn(this.driving.v!);
    this.weather.update(dt);
    Vehicle.road = this.weather.grip;
    this.autosave(dt);
    this.interact();
    p.update(dt, inp, this.rig.yaw);
    this.driving.update(dt);
    this.transit.update();
    if (this.seat) this.life.feel(0, 0.012 * dt, 0.012 * dt);
    if (this.indoor.seated) this.life.feel(0, 0.01 * dt, 0.01 * dt);
    if (this.swingT) this.swinging(dt);
    p.ch.update(dt);
    const moving = p.mode === 'foot' ? (p.speed > 4.5 ? 1.6 : p.speed > 0.5 ? 0.6 : 0) : this.driving.kind === 'bike' && !this.driving.v?.spec.fuel ? 0.9 : 0;
    this.life.update(hours, moving);
    const v = this.driving.phase === 'driving' ? this.driving.v : null;
    if (v?.owner === 'share') { const c = (dt / 60) * 40; this.shareDue += c; if (this.shareDue > 40) (this.S.money -= Math.floor(this.shareDue)), (this.shareDue -= Math.floor(this.shareDue)); }
    const st = S.stats;
    if (p.mode === 'foot') st.walked = (st.walked ?? 0) + p.speed * dt;
    else if (v) st[v.spec.fuel ? 'driven' : 'cycled'] = (st[v.spec.fuel ? 'driven' : 'cycled'] ?? 0) + Math.abs(v.v) * dt;
    p.fitness = (st.fitness ?? 0) / 100;
    this.nav.update(dt);
    this.indoor.update(dt);
    // the town around the player
    const w = this.worldPos(), out = !this.indoor.inside, env = this.env();
    if (out) this.crowd.update(dt, env);
    this.vehicles.update(this.vpos.set(w.x, p.pos.y, w.z), dt);
    this.wild.update(dt, this.vpos, S.hour, p.speed);
    const people: Obstacle[] = v || !out || this.transit.riding ? [] : [{ x: p.pos.x, z: p.pos.z, r: 0.5, v: 0, player: true }];
    this.traffic.player = { x: w.x, z: w.z, v: v ? Math.abs(v.v) : 0, inCar: !!v };
    this.traffic.update(dt, this.vpos, env.view, S.hour, this.sky.night, [...people, ...this.crowd.obstacles()]);
    for (const f of this.updaters) f(dt, hours);
  }
  /** the living background of the title screen */
  private idle(dt: number) {
    this.S.hour = 18.2 + Math.sin(this.menuT * 0.02) * 0.5;
    this.weather.update(dt);
    this.vpos.copy(this.player.pos);
    this.traffic.player = { x: this.vpos.x, z: this.vpos.z, v: 0, inCar: false };
    this.traffic.update(dt, this.vpos, { x: 0, z: 1 }, this.S.hour, this.sky.night, this.crowd.obstacles());
    this.crowd.update(dt, { ...this.env(), onFoot: false });
    this.wild.update(dt, this.vpos, this.S.hour, 0);
  }
  private shareDue = 0;
  private vpos = new THREE.Vector3();
  private swinging(dt: number) {
    const s = this.swingT!, p = this.player, a = Math.sin((s.t += dt) * 2.4) * Math.min(0.7, s.t * 0.12), L = 1.92, it = s.it, f = 0.1 + Math.sin(a) * L, sx = 0.8;
    p.pos.set(it.x + Math.sin(it.a) * f + Math.cos(it.a) * sx, it.y + 2.4 - Math.cos(a) * L - 0.42, it.z + Math.cos(it.a) * f - Math.sin(it.a) * sx);
    p.ch.root.position.copy(p.pos);
    p.ch.root.rotation.set(-a, it.a, 0, 'YXZ');
  }

  /** Camera, light, uniforms, interface and drawing. */
  private present(dt: number, draw: boolean) {
    const p = this.player, S = this.S, car = this.driving.phase === 'driving' ? this.driving.v : null, inside = this.indoor.inside, ride = this.transit.riding, sim = this.inMenu || (this.playing && !this.paused) ? dt : 0;
    if (this.preview) {
      const f = p.heading, d = 3.1, px = p.pos.x + Math.sin(f) * d, pz = p.pos.z + Math.cos(f) * d, side = innerWidth > 760 ? -0.95 : 0;
      this.camera.position.set(px, p.pos.y + 1.35, pz);
      this.camera.lookAt(p.pos.x - Math.cos(f) * side, p.pos.y + 0.98, p.pos.z + Math.sin(f) * side);
      if (this.camera.fov !== 46) (this.camera.fov = 46), this.camera.updateProjectionMatrix();
    } else if (this.inMenu) {
      // a slow sway above Ország út with the whole viaduct in view
      const l = LANDMARKS.find((q) => q.id === 'viaduct')!, k = Math.sin((this.menuT += dt) * 0.05), x = 733 + k * 1.6, z = 200 + k * 2.4, y = this.map.height(l.x, l.z), side = innerWidth > 760 ? 13 : 0;
      this.camera.position.set(x, this.map.height(733, 200) + 4.2 + k * 0.8, z);
      this.camera.lookAt(l.x + side * 0.4, y + 10, l.z + side * 0.4);
      if (this.camera.fov !== 50) (this.camera.fov = 50), this.camera.updateProjectionMatrix();
    } else this.rig.update(dt, this.input, { x: p.pos.x, y: p.pos.y - (p.mode === 'seat' && !inside ? 0.25 : 0), z: p.pos.z, heading: p.heading, speed: car ? car.v : ride ? this.transit.bus!.v : p.speed, kind: ride ? 'bus' : this.driving.kind, inside: inside ? this.indoor.room!.bounds : undefined, ...this.camOpts });
    const w = this.worldPos(), at = this.vpos.set(w.x, inside ? this.indoor.back.y : p.pos.y, w.z);
    this.terrain.update(w.x, w.z);
    this.trim(w.x, w.z);
    this.veg.update(at, sim, this.wx.wind);
    this.water.update(sim, this.wx.wind, this.wx.rain);
    this.sky.update(S.hour, S.doy, this.wx, at, sim);
    if (draw) this.sky.updateEnv(this.renderer, this.scene);
    const u = this.bld.u;
    u.uNight.value = this.sky.night;
    u.uHour.value = S.hour;
    u.uSnow.value = groundUniforms.uSnow.value;
    u.uWet.value = groundUniforms.uWet.value;
    this.props.update(at, this.sky.night);
    this.precip.update(this.wx, this.camera.position, sim, inside);
    if (this.frame % 20 === 1) { this.street = inside ? this.indoor.room!.name : this.idx.streetName(w.x, w.z); this.mk = this.markers.flatMap((f) => f()); if (this.nav.target) this.mk.push({ x: this.nav.target.x, z: this.nav.target.z, kind: 'waypoint', label: this.nav.target.label }); }
    if (this.playing) this.hud.update({
      x: w.x, z: w.z, heading: p.heading, yaw: this.rig.yaw, street: this.street, money: S.money, hour: S.hour, day: WEEK[this.weekday], weather: this.weatherLabel, hunger: S.hunger, energy: S.energy, comfort: S.comfort, stamina: p.stamina,
      car: car ? { name: car.spec.name, kmh: Math.abs(car.v) * 3.6, fuel: car.fuel, tank: car.spec.tank, cond: car.cond } : null, track: this.races.track() ?? this.jobs.track() ?? this.play.track() ?? this.missions.track(), nav: this.nav.info, markers: this.mk, route: this.nav.route, indoor: inside,
    }, dt);
    this.renderer.toneMappingExposure = inside ? 1.02 : this.sky.exposure;
    const dc = this.debugCam;
    if (dc) this.camera.position.set(dc[0], dc[1], dc[2]), this.camera.lookAt(dc[3], dc[4], dc[5]);
    this.camera.updateMatrixWorld();
    this.labels.update(this.camera, dt, innerWidth, innerHeight);
    if (draw) this.renderer.render(inside ? this.indoor.scene : this.scene, this.camera);
    if (draw && this.shoot) this.snapshot();
    this.prev = damp(this.prev, dt, 2, dt);
  }
  /** small picture of the frame that was just drawn */
  private snapshot() {
    const f = this.shoot!, src = this.renderer.domElement, c = document.createElement('canvas'), W = 384, H = 240, k = Math.min(src.width / W, src.height / H), w = W * k, h = H * k;
    this.shoot = null;
    c.width = W;
    c.height = H;
    c.getContext('2d')!.drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, W, H);
    f(c.toDataURL('image/jpeg', 0.7));
  }
  camOpts: { photo?: boolean; eye?: number } = {};
  get fps() { return 1 / Math.max(0.001, this.prev); }
}
export { Character, type Building };
