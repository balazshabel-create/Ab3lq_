import * as THREE from 'three';
import { CameraRig } from '../core/camera';
import { Input } from '../core/input';
import { Player } from '../entities/player';
import { GroundPainter, groundUniforms, makeDetailTexture } from '../world/ground';
import { WorldIndex } from '../world/index';
import { MapData } from '../world/mapdata';
import { Roads } from '../world/roads';
import { Precipitation, Sky, type Weather } from '../world/sky';
import { Surfaces } from '../world/surfaces';
import { Terrain } from '../world/terrain';
import { WaterSystem } from '../world/water';

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.12, 26000);
  map = new MapData();
  input: Input;
  idx!: WorldIndex; surf!: Surfaces; terrain!: Terrain; water!: WaterSystem; sky!: Sky; precip!: Precipitation; player!: Player; rig!: CameraRig; roads!: Roads;
  hour = 10;
  weather: Weather = { cloud: 0.35, rain: 0, fog: 0, wind: 0.3, snow: 0 };
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.input = new Input(canvas);
  }
  async boot(progress: (f: number, l: string) => void) {
    await this.map.load('./map/', progress);
    this.idx = new WorldIndex(this.map);
    this.surf = new Surfaces(this.map);
    progress(0.8, 'Painting fields and forests');
    await new Promise((r) => setTimeout(r));
    groundUniforms.uDetail.value = makeDetailTexture();
    const painter = new GroundPainter(this.map, this.idx);
    this.terrain = new Terrain(this.map, painter, painter.worldTexture());
    this.roads = new Roads(this.map, this.idx, this.surf);
    this.terrain.listeners.push(this.roads);
    this.water = new WaterSystem(this.map);
    this.scene.add(this.terrain.group, this.roads.group, this.roads.buildBridges(), this.water.group);
    this.sky = new Sky(this.scene, 2048);
    this.precip = new Precipitation(this.scene);
    this.player = new Player(this.map, this.surf, this.water);
    this.scene.add(this.player.ch.root);
    this.rig = new CameraRig(this.camera, this.map, this.surf);
    this.player.teleport(0, 20);
    this.rig.snap(this.player.pos, 0);
    progress(0.9, 'Building the town');
    this.terrain.warm(this.player.pos.x, this.player.pos.z);
    this.resize();
    addEventListener('resize', () => this.resize());
    this.input.enabled = true;
    let last = performance.now();
    this.renderer.setAnimationLoop((t) => { const dt = Math.min(0.05, Math.max(0, (t - last) / 1000)); last = t; if (!(this as any).manual) this.step(dt); });
  }
  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }
  step(dt: number) {
    this.input.poll(dt);
    const p = this.player;
    p.update(dt, this.input, this.rig.yaw);
    p.ch.update(dt);
    this.rig.update(dt, this.input, { x: p.pos.x, y: p.pos.y, z: p.pos.z, heading: p.heading, speed: p.speed, kind: 'foot' });
    this.terrain.update(p.pos.x, p.pos.z);
    this.water.update(dt, this.weather.wind, this.weather.rain);
    this.sky.update(this.hour, 172, this.weather, p.pos, dt);
    this.sky.updateEnv(this.renderer, this.scene);
    this.precip.update(this.weather, this.camera.position, dt, false);
    this.renderer.toneMappingExposure = this.sky.exposure;
    this.input.endFrame();
    this.renderer.render(this.scene, this.camera);
  }
}
