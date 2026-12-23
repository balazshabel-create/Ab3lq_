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
import { Panels } from '../ui/panels';
import { Buildings } from '../world/buildings';
import { GroundPainter, groundUniforms, makeDetailTexture } from '../world/ground';
import { WorldIndex } from '../world/index';
import type { Spot } from '../world/interior';
import { LANDMARKS, Landmarks } from '../world/landmarks';
import { type Building, MapData } from '../world/mapdata';
import { type Place, Places } from '../world/places';
import { type Item, Props, type Seat } from '../world/props';
import { Roads } from '../world/roads';
import { Router } from '../world/router';
import { Precipitation, Sky, type Weather } from '../world/sky';
import { Surfaces } from '../world/surfaces';
import { Terrain } from '../world/terrain';
import { Vegetation } from '../world/vegetation';
import { WaterSystem } from '../world/water';
import { Driving } from './driving';
import { Indoor } from './indoor';
import { type Act, Interact } from './interact';
import { type ItemDef, ITEMS } from './items';
import { Life } from './life';
import { Nav } from './nav';
import { newSave, readSettings, type SaveData } from './state';
import { Transit } from './transit';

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
  driving!: Driving; indoor!: Indoor; transit!: Transit; life!: Life; nav!: Nav; act!: Interact;
  // interface
  view!: MapView; hud!: Hud; dialog!: Dialog; panels!: Panels; labels!: Labels;
  // optional systems plug in through these hooks
  audio?: any; missions?: any; jobs?: any; estate?: any; garage?: any;
  services?: (p: Place, clerk: Person) => boolean;
  itemUse?: (id: string) => { label: string; run: () => void } | null;
  hintCollectible?: () => { x: number; z: number; text: string } | null;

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
    this.wire();
    this.placeFleet();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.begin();
    let last = performance.now();
    this.renderer.setAnimationLoop((t) => {
      const dt = clamp((t - last) / 1000, 0, 0.05);
      last = t;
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
    bus.on('drive:start', (v: Vehicle) => {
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

  /** Puts the current save state into the world. */
  begin() {
    const S = this.S;
    this.player.ch.setLook(S.look);
    this.playing = true;
    this.pause(false);
    this.teleport(S.x, S.z, S.h);
    this.hud.show(true);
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
    else if (kind === 'piano') { p.mode = 'seat'; p.ch.anim = 'work'; this.audio?.piano?.(); }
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

  resize() {
    const q = { low: 0.75, medium: 1, high: 1.35, ultra: 2 }[this.settings.quality];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio * (q < 1 ? q : 1), Math.max(q, 1)));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // --------------------------------------------------------------------------------- main loop
  private interact() {
    if (this.paused || this.dialog.open) { this.hud.prompts([]); this.labels.setTag(null); return; }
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
    this.present(dt, draw);
    inp.endFrame();
  }
  private simulate(dt: number) {
    const p = this.player, inp = this.input, S = this.S, hours = (dt * 24) / (this.settings.dayMinutes * 60);
    S.played += dt;
    this.advance(hours);
    if (inp.hit('camera')) this.rig.view = (this.rig.view + 1) % 4;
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
    const p = this.player, S = this.S, car = this.driving.phase === 'driving' ? this.driving.v : null, inside = this.indoor.inside, ride = this.transit.riding, sim = this.playing && !this.paused ? dt : 0;
    if (this.preview) {
      const f = p.heading, d = 3.1, px = p.pos.x + Math.sin(f) * d, pz = p.pos.z + Math.cos(f) * d, side = innerWidth > 760 ? -0.95 : 0;
      this.camera.position.set(px, p.pos.y + 1.35, pz);
      this.camera.lookAt(p.pos.x - Math.cos(f) * side, p.pos.y + 0.98, p.pos.z + Math.sin(f) * side);
      if (this.camera.fov !== 46) (this.camera.fov = 46), this.camera.updateProjectionMatrix();
    } else this.rig.update(dt, this.input, { x: p.pos.x, y: p.pos.y - (p.mode === 'seat' && !inside ? 0.25 : 0), z: p.pos.z, heading: p.heading, speed: car ? car.v : ride ? this.transit.bus!.v : p.speed, kind: ride ? 'bus' : this.driving.kind, inside: inside ? this.indoor.room!.bounds : undefined, ...this.camOpts });
    const w = this.worldPos(), at = this.vpos.set(w.x, inside ? this.indoor.back.y : p.pos.y, w.z);
    this.terrain.update(w.x, w.z);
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
      car: car ? { name: car.spec.name, kmh: Math.abs(car.v) * 3.6, fuel: car.fuel, tank: car.spec.tank, cond: car.cond } : null, track: this.missions?.track() ?? null, nav: this.nav.info, markers: this.mk, route: this.nav.route, indoor: inside,
    }, dt);
    this.renderer.toneMappingExposure = inside ? 1.02 : this.sky.exposure;
    const dc = this.debugCam;
    if (dc) this.camera.position.set(dc[0], dc[1], dc[2]), this.camera.lookAt(dc[3], dc[4], dc[5]);
    this.camera.updateMatrixWorld();
    this.labels.update(this.camera, dt, innerWidth, innerHeight);
    if (draw) this.renderer.render(inside ? this.indoor.scene : this.scene, this.camera);
    this.prev = damp(this.prev, dt, 2, dt);
  }
  camOpts: { photo?: boolean; eye?: number } = {};
  get fps() { return 1 / Math.max(0.001, this.prev); }
}
export { Character, type Building };
