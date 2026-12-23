import * as THREE from 'three';
import { CameraRig } from '../core/camera';
import { bus } from '../core/events';
import { Input } from '../core/input';
import { clamp } from '../core/math';
import { Player } from '../entities/player';
import { Traffic, type Obstacle } from '../entities/traffic';
import { SPECS, type VKind } from '../entities/vehicle-models';
import { Vehicle, VehicleSystem } from '../entities/vehicles';
import { Hud, type Prompt } from '../ui/hud';
import { MapView } from '../ui/mapview';
import { Buildings } from '../world/buildings';
import { GroundPainter, groundUniforms, makeDetailTexture } from '../world/ground';
import { WorldIndex } from '../world/index';
import { Landmarks } from '../world/landmarks';
import { MapData } from '../world/mapdata';
import { Places } from '../world/places';
import { Props } from '../world/props';
import { Roads } from '../world/roads';
import { Router } from '../world/router';
import { Precipitation, Sky, type Weather } from '../world/sky';
import { Surfaces } from '../world/surfaces';
import { Terrain } from '../world/terrain';
import { Vegetation } from '../world/vegetation';
import { WaterSystem } from '../world/water';
import { Driving } from './driving';

const tick = () => new Promise((r) => setTimeout(r));

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.12, 26000);
  map = new MapData();
  events = bus;
  input: Input;
  idx!: WorldIndex; surf!: Surfaces; terrain!: Terrain; water!: WaterSystem; sky!: Sky; precip!: Precipitation; player!: Player; rig!: CameraRig; roads!: Roads;
  bld!: Buildings; lm!: Landmarks; veg!: Vegetation; places!: Places; props!: Props; router!: Router; vehicles!: VehicleSystem; traffic!: Traffic; view!: MapView; hud!: Hud; driving!: Driving;
  audio?: any;
  money?: any;
  hour = 10;
  day = 1;
  doy = 172;
  weather: Weather = { cloud: 0.35, rain: 0, fog: 0, wind: 0.3, snow: 0 };
  manual = false;
  debugCam: number[] | null = null; // [x,y,z, tx,ty,tz] used by screenshot tooling
  private frame = 0;
  private street = '';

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
    progress(0.94, 'Starting buses and trains');
    await tick();
    this.vehicles = new VehicleSystem(map, this.idx, this.surf);
    this.traffic = new Traffic(map, this.idx, this.surf, this.vehicles, this.router);
    this.traffic.buildLines();
    this.traffic.addTrains(this.lm.railRoutes(), { x: 829, z: -658 });
    scene.add(this.vehicles.group, this.traffic.group);
    this.driving = new Driving(this);
    this.view = new MapView(map, this.idx);
    this.hud = new Hud(document.getElementById('ui')!, this.view);
    this.placeFleet();
    this.teleport(-6, 22, 2.4);
    this.resize();
    addEventListener('resize', () => this.resize());
    this.input.enabled = true;
    this.hud.show(true);
    let last = performance.now();
    this.renderer.setAnimationLoop((t) => {
      const dt = clamp((t - last) / 1000, 0, 0.05);
      last = t;
      if (!this.manual) this.step(dt);
    });
  }

  /** Moves the player anywhere and streams the surroundings in before the next frame. */
  teleport(x: number, z: number, h = 0, y?: number) {
    this.player.teleport(x, z, y, h);
    this.rig.snap(this.player.pos, h);
    this.terrain.warm(x, z);
    this.traffic.prefill(this.player.pos);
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

  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Context actions close to the player; the first one is bound to E, vehicles to F. */
  private interact() {
    const p = this.player, list: Prompt[] = [];
    if (this.driving.phase === 'driving') {
      if (Math.abs(this.driving.v!.v) < 4) list.push({ key: 'F', label: this.driving.kind === 'bike' ? 'Get off' : 'Get out' });
    } else if (!this.driving.active && p.mode === 'foot' && !p.swimming) {
      const v = this.vehicles.nearest(p.pos.x, p.pos.z, 2.6);
      if (v) {
        list.push({ key: 'F', label: v.spec.cls === 'bike' ? `Ride ${v.spec.name}` : `Drive ${v.spec.name}`, sub: v.owner === 'share' ? 'BiaShare' : '' });
        if (this.input.hit('vehicle')) this.driving.enter(v);
      } else if (this.vehicles.nearestParked(p.pos.x, p.pos.z, 0.9)) list.push({ key: '–', label: 'Locked', sub: 'this car belongs to a resident' });
    }
    this.hud.prompts(list);
  }

  step(dt: number, draw = true) {
    this.frame++;
    const p = this.player, inp = this.input;
    inp.poll(dt);
    if (inp.hit('camera')) this.rig.view = (this.rig.view + 1) % 4;
    this.interact();
    p.update(dt, inp, this.rig.yaw);
    this.driving.update(dt);
    p.ch.update(dt);
    const car = this.driving.phase === 'driving' ? this.driving.v : null;
    this.rig.update(dt, inp, { x: p.pos.x, y: p.pos.y, z: p.pos.z, heading: p.heading, speed: car ? car.v : p.speed, kind: this.driving.kind });
    this.terrain.update(p.pos.x, p.pos.z);
    this.veg.update(p.pos, dt, this.weather.wind);
    this.water.update(dt, this.weather.wind, this.weather.rain);
    this.sky.update(this.hour, this.doy, this.weather, p.pos, dt);
    if (draw) this.sky.updateEnv(this.renderer, this.scene);
    const u = this.bld.u;
    u.uNight.value = this.sky.night;
    u.uHour.value = this.hour;
    u.uSnow.value = groundUniforms.uSnow.value;
    u.uWet.value = groundUniforms.uWet.value;
    this.props.update(p.pos, this.sky.night);
    this.vehicles.update(p.pos, dt);
    const people: Obstacle[] = car ? [] : [{ x: p.pos.x, z: p.pos.z, r: 0.5, v: 0, player: true }];
    this.traffic.player = { x: p.pos.x, z: p.pos.z, v: car ? Math.abs(car.v) : 0, inCar: !!car };
    this.traffic.update(dt, p.pos, { x: Math.sin(this.rig.yaw), z: Math.cos(this.rig.yaw) }, this.hour, this.sky.night, people);
    this.precip.update(this.weather, this.camera.position, dt, false);
    if (this.frame % 20 === 1) this.street = this.idx.streetName(p.pos.x, p.pos.z);
    this.hud.update({
      x: p.pos.x, z: p.pos.z, heading: p.heading, yaw: this.rig.yaw, street: this.street, money: 25000, hour: this.hour, day: `Day ${this.day}`, weather: '', hunger: 1, energy: 1, comfort: 1, stamina: p.stamina,
      car: car ? { name: car.spec.name, kmh: Math.abs(car.v) * 3.6, fuel: car.fuel, tank: car.spec.tank, cond: car.cond } : null, track: null, nav: null, markers: [], route: null, indoor: false,
    }, dt);
    this.renderer.toneMappingExposure = this.sky.exposure;
    inp.endFrame();
    const dc = this.debugCam;
    if (dc) this.camera.position.set(dc[0], dc[1], dc[2]), this.camera.lookAt(dc[3], dc[4], dc[5]), this.camera.updateMatrixWorld();
    if (draw) this.renderer.render(this.scene, this.camera);
  }
}
