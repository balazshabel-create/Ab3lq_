import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp, pick } from '../core/math';
import { Cover } from '../world/cover';
import { Kit } from '../world/kit';
import type { MapData } from '../world/mapdata';
import type { WaterSystem } from '../world/water';

export type AnimalKind = 'dog' | 'cat' | 'deer' | 'pigeon' | 'duck' | 'swan' | 'stork' | 'horse';
/** Legs and wings are swung in the vertex shader: uv.x carries the part (1-4 legs, 5-6 wings, 7 head). */
const cache = new Map<string, THREE.BufferGeometry>();
function geometry(kind: AnimalKind, v: number): THREE.BufferGeometry {
  const key = `${kind}${v}`, c = cache.get(key);
  if (c) return c;
  const k = new Kit(), ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number, col: number) => k.add(new THREE.SphereGeometry(1, 10, 7), col, new THREE.Matrix4().makeScale(rx, ry, rz).setPosition(x, y, z));
  const legs = (h: number, x: number, z0: number, z1: number, r: number, col: number, foot: number) => { [[x, z1], [-x, z1], [x, z0], [-x, z0]].forEach(([a, b], i) => { k.glow = i + 1; k.cyl(a, 0.02, b, r * 0.8, r, h, col, 6); k.box(a, 0.02, b + r * 0.5, r * 2, 0.04, r * 2.8, foot); }); k.glow = 0; };
  if (kind === 'dog') {
    const [a, b] = [[0x7a5232, 0x4a3020], [0xd9c4a0, 0xb99e72], [0x26221f, 0x8a5a34], [0xece6da, 0x3a3230], [0x9a6a3a, 0xe8dcc8]][v % 5], s = [1, 1.1, 1.05, 0.7, 0.8][v % 5];
    ball(0, 0.42 * s, 0, 0.12 * s, 0.13 * s, 0.3 * s, a); ball(0, 0.44 * s, 0.17 * s, 0.13 * s, 0.15 * s, 0.17 * s, a);
    legs(0.36 * s, 0.075 * s, -0.2 * s, 0.2 * s, 0.032 * s, a, b);
    k.glow = 7; k.cyl(0, 0.46 * s, 0.27 * s, 0.075 * s, 0.065 * s, 0.17 * s, a, 7); ball(0, 0.65 * s, 0.33 * s, 0.078 * s, 0.075 * s, 0.1 * s, a); k.box(0, 0.625 * s, 0.44 * s, 0.065 * s, 0.055 * s, 0.13 * s, b); k.box(0, 0.645 * s, 0.505 * s, 0.03 * s, 0.025 * s, 0.02 * s, 0x111111);
    for (const q of [-1, 1]) { k.box(q * 0.062 * s, 0.715 * s, 0.3 * s, 0.022 * s, 0.09 * s, 0.05 * s, b, 0, q * 0.35); k.box(q * 0.036 * s, 0.67 * s, 0.415 * s, 0.014 * s, 0.014 * s, 0.01 * s, 0x111111); }
    k.glow = 8; k.beam(new THREE.Vector3(0, 0.5 * s, -0.27 * s), new THREE.Vector3(0, 0.68 * s, -0.42 * s), 0.035 * s, 0.035 * s, b); k.glow = 0; k.cyl(0, 0.5 * s, 0.26 * s, 0.083 * s, 0.08 * s, 0.025, 0xb5322b, 8);
  } else if (kind === 'cat') {
    const a = [0x8a6a44, 0x2c2a2a, 0xd8d0c4, 0xc07a34][v % 4];
    ball(0, 0.22, 0, 0.065, 0.07, 0.17, a); legs(0.19, 0.04, -0.11, 0.11, 0.016, a, a);
    k.glow = 7; ball(0, 0.31, 0.19, 0.05, 0.045, 0.05, a); for (const q of [-1, 1]) { k.add(new THREE.ConeGeometry(0.018, 0.04, 4), a, new THREE.Matrix4().makeTranslation(q * 0.03, 0.36, 0.18)); k.box(q * 0.02, 0.318, 0.236, 0.01, 0.012, 0.006, 0x8ab04a); }
    k.glow = 8; k.beam(new THREE.Vector3(0, 0.25, -0.15), new THREE.Vector3(0, 0.42, -0.24), 0.02, 0.02, a);
  } else if (kind === 'deer' || kind === 'horse') {
    const h = kind === 'horse', a = h ? [0x5a3420, 0x2e2320, 0xb9b2a6][v % 3] : 0x8a5c34, b = h ? 0x1c1614 : 0xd9c4a4, s = h ? 1.6 : 0.92;
    ball(0, 0.92 * s, 0, 0.2 * s, 0.22 * s, 0.48 * s, a); ball(0, 0.9 * s, -0.36 * s, 0.17 * s, 0.2 * s, 0.17 * s, h ? a : b); legs(0.86 * s, 0.11 * s, -0.33 * s, 0.33 * s, 0.035 * s, a, 0x221a16);
    k.glow = 7; k.beam(new THREE.Vector3(0, 0.98 * s, 0.36 * s), new THREE.Vector3(0, 1.4 * s, 0.6 * s), 0.12 * s, 0.17 * s, a); ball(0, 1.45 * s, 0.68 * s, 0.075 * s, 0.085 * s, 0.17 * s, a); ball(0, 1.42 * s, 0.82 * s, 0.045 * s, 0.05 * s, 0.05 * s, 0x2a1f1a);
    for (const q of [-1, 1]) { k.box(q * 0.075 * s, 1.55 * s, 0.6 * s, 0.03 * s, 0.13 * s, 0.05 * s, a, 0, q * 0.5); if (!h && v % 2 === 0) for (let i = 0; i < 3; i++) k.beam(new THREE.Vector3(q * (0.04 + i * 0.05), 1.52 + i * 0.12, 0.56), new THREE.Vector3(q * (0.1 + i * 0.05), 1.66 + i * 0.12, 0.56 + (i % 2) * 0.12), 0.022, 0.022, 0xb9a482); }
    if (h) k.box(0, 1.33 * s, 0.42 * s, 0.04 * s, 0.42 * s, 0.1 * s, b, 0, 0, 0.52);
    k.glow = 8; h ? k.beam(new THREE.Vector3(0, 1.02 * s, -0.46 * s), new THREE.Vector3(0, 0.55 * s, -0.6 * s), 0.08 * s, 0.08 * s, b) : ball(0, 1.0 * s, -0.5 * s, 0.05, 0.08, 0.04, 0xf0e8dc);
  } else {
    const S = { pigeon: [0.09, 0.075, 0.16, 0x7d8794, 0x4a5a5e, 0xc87a52], duck: [0.11, 0.1, 0.2, 0x8a7a62, 0x1f5a3a, 0xd8a02c], swan: [0.24, 0.22, 0.42, 0xf4f2ec, 0xf4f2ec, 0xd8702c], stork: [0.16, 0.16, 0.3, 0xf2f0ea, 0xf2f0ea, 0xc8402c] }[kind], [rx, ry, rz, body, head, bill] = S, stork = kind === 'stork', y = stork ? 0.86 : kind === 'pigeon' ? 0.15 : ry * 0.55;
    ball(0, y, 0, rx, ry, rz, body); k.beam(new THREE.Vector3(0, y + ry * 0.2, -rz * 0.7), new THREE.Vector3(0, y + ry * 0.4, -rz * 1.45), rx * 1.1, ry * 0.2, stork ? 0x1c1c1c : body);
    const nh = kind === 'swan' ? 0.62 : stork ? 0.42 : kind === 'duck' ? 0.16 : 0.09;
    k.glow = 7; k.beam(new THREE.Vector3(0, y + ry * 0.3, rz * 0.72), new THREE.Vector3(0, y + nh, rz * 0.95), rx * 0.42, rx * 0.42, kind === 'duck' ? 0xe8e4da : head); ball(0, y + nh + 0.02, rz * 1.02, rx * 0.38, rx * 0.38, rx * 0.5, head); k.box(0, y + nh + 0.01, rz * 1.02 + rx * (stork ? 1.1 : 0.62), rx * 0.2, rx * 0.12, rx * (stork ? 1.7 : 0.5), bill);
    if (kind === 'pigeon' || stork) { k.glow = 1; k.cyl(rx * 0.4, 0, 0, 0.008, 0.01, y, bill, 5); k.glow = 2; k.cyl(-rx * 0.4, 0, 0, 0.008, 0.01, y, bill, 5); }
    for (const q of [1, -1]) { k.glow = q > 0 ? 5 : 6; k.box(q * rx * 1.02, y + ry * 0.25, -rz * 0.1, rx * 0.12, ry * 1.1, rz * 1.5, stork ? 0x26262a : kind === 'duck' ? 0x6e604c : body); k.box(q * rx * 1.02, y + ry * 0.85, -rz * 0.1, rx * 0.1, ry * 0.9, rz * 1.2, body); }
  }
  const g = k.geo();
  cache.set(key, g);
  return g;
}
const shared = { uTime: { value: 0 } };
export class Animal {
  mesh: THREE.Mesh;
  u = { uGait: { value: 0 }, uFly: { value: 0 }, uHead: { value: 0 }, uTail: { value: 0 }, uPhase: { value: Math.random() * 6 } };
  pos = new THREE.Vector3();
  heading = Math.random() * 6.28;
  v = 0;
  state = 'idle';
  t = Math.random() * 4;
  tx = 0;
  tz = 0;
  vy = 0;
  constructor(public kind: AnimalKind, variant = Math.floor(Math.random() * 9)) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), piv = kind === 'dog' ? [0.36, 0.44] : kind === 'cat' ? [0.18, 0.24] : kind === 'deer' ? [0.8, 0.95] : kind === 'horse' ? [1.38, 1.55] : [0.15, 0.1];
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = `uniform float uGait, uFly, uHead, uTail, uPhase;
        vec3 rx(vec3 p, float a, float y, float z){ float c = cos(a), n = sin(a); p.y -= y; p.z -= z; return vec3(p.x, p.y * c - p.z * n + y, p.y * n + p.z * c + z); }
        vec3 rz(vec3 p, float a, float x, float y){ float c = cos(a), n = sin(a); p.x -= x; p.y -= y; return vec3(p.x * c - p.y * n + x, p.x * n + p.y * c + y, p.z); }
        ` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float k = floor(uv.x + 0.5);
        if (k > 0.5 && k < 4.5) { float ph = (k < 1.5 || k > 3.5) ? 0.0 : 3.1416; float hz = k < 2.5 ? ${piv[1] * 0.5} : -${piv[1] * 0.5}; transformed = rx(transformed, sin(uPhase + ph) * uGait, ${piv[0].toFixed(3)}, hz); }
        else if (k > 4.5 && k < 6.5) { float sg = k < 5.5 ? 1.0 : -1.0; if (uFly > 0.01) transformed = rz(transformed, -sg * uFly * (1.5 + sin(uPhase * 2.2) * 0.75), sg * 0.05, ${(piv[1] + 0.03).toFixed(3)}); }
        else if (k > 6.5 && k < 7.5) transformed = rx(transformed, uHead, ${piv[1].toFixed(3)}, ${(piv[1] * 0.55).toFixed(3)});
        else if (k > 7.5) transformed.x += sin(uPhase * 1.7) * uTail * abs(transformed.z) * 0.35;`);
    };
    m.customProgramCacheKey = () => `animal-${kind}`;
    this.mesh = new THREE.Mesh(geometry(kind, variant), m);
    this.mesh.castShadow = true;
    this.mesh.rotation.order = 'YXZ';
  }
  sync(dt: number) {
    const s = { dog: 5.2, cat: 9, deer: 3, horse: 2.2, pigeon: 16, duck: 5, swan: 3, stork: 3 }[this.kind];
    this.u.uPhase.value += dt * (this.u.uFly.value > 0.1 ? 13 : 1.5 + this.v * s);
    this.u.uGait.value = damp(this.u.uGait.value, clamp(this.v * 0.45, 0, 0.75), 10, dt);
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;
  }
  dispose() { (this.mesh.material as THREE.Material).dispose(); }
}

/** Ambient animals that live around the player: pigeons, ducks and swans, deer, cats and storks. */
export class Wildlife {
  group = new THREE.Group();
  list: Animal[] = [];
  private t = 0;
  onFlap: ((x: number, z: number) => void) | null = null;
  constructor(private map: MapData, private water: WaterSystem) {}
  private add(k: AnimalKind, x: number, z: number, y = this.map.height(x, z)) {
    const a = new Animal(k);
    a.pos.set(x, y, z);
    a.sync(0);
    this.list.push(a);
    this.group.add(a.mesh);
    return a;
  }
  private count(...k: AnimalKind[]) { return this.list.reduce((n, a) => n + (k.includes(a.kind) ? 1 : 0), 0); }
  update(dt: number, p: THREE.Vector3, hour: number, speed: number) {
    shared.uTime.value += dt;
    this.list = this.list.filter((a) => {
      if (Math.hypot(a.pos.x - p.x, a.pos.z - p.z) < (a.kind === 'deer' || a.kind === 'swan' ? 190 : 130) && a.pos.y < 400 && !(a.state === 'fly' && a.pos.y > this.map.height(a.pos.x, a.pos.z) + 38)) return true;
      this.group.remove(a.mesh);
      a.dispose();
      return false;
    });
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.6;
      const a = Math.random() * 6.283, d = 45 + Math.random() * 55, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d, c = this.map.coverAt(x, z), day = hour > 5.5 && hour < 20.5, lv = this.water.level(x, z);
      if (lv !== null && this.count('duck', 'swan') < 9 && lv - this.map.height(x, z) > 0.4) { const k: AnimalKind = Math.random() < 0.25 ? 'swan' : 'duck'; for (let i = 0; i < (k === 'duck' ? 3 : 2); i++) this.add(k, x + i * 1.3, z + (i % 2), lv - 0.03); }
      else if (day && (c === Cover.plaza || c === Cover.park || c === Cover.path) && this.count('pigeon') < 12) for (let i = 0; i < 4; i++) this.add('pigeon', x + Math.random() * 4, z + Math.random() * 4);
      else if (c === Cover.garden && this.count('cat') < 2 && Math.random() < 0.3) this.add('cat', x, z);
      else if ((c === Cover.forest || c === Cover.meadow || c === Cover.scrub || c === Cover.farmland) && this.count('deer') < 4 && Math.random() < 0.35 && Math.hypot(p.x, p.z) > 700) for (let i = 0; i < 2; i++) this.add('deer', x + i * 3, z + i * 2);
      else if (day && (c === Cover.wetland || c === Cover.meadow) && this.count('stork') < 1 && Math.random() < 0.3) this.add('stork', x, z);
    }
    for (const a of this.list) {
      const dx = a.pos.x - p.x, dz = a.pos.z - p.z, d = Math.hypot(dx, dz), wat = a.kind === 'duck' || a.kind === 'swan', bird = a.kind === 'pigeon' || a.kind === 'stork' || a.kind === 'duck';
      const scare = { pigeon: 3.2, duck: 4, swan: 0, stork: 12, deer: 26, cat: 4, dog: 0, horse: 0 }[a.kind] * (speed > 4 ? 1.7 : 1);
      a.t -= dt;
      if (d < scare && a.state !== 'fly' && a.state !== 'flee') { a.state = bird ? 'fly' : 'flee'; a.t = 5 + Math.random() * 3; a.heading = Math.atan2(dx, dz) + (Math.random() - 0.5) * 0.9; a.vy = 2.5; if (bird) this.onFlap?.(a.pos.x, a.pos.z); }
      if (a.state === 'fly') {
        a.v = damp(a.v, 7, 2, dt);
        a.vy = damp(a.vy, 1.7, 0.6, dt);
        a.pos.y += a.vy * dt;
        a.u.uFly.value = damp(a.u.uFly.value, 1, 9, dt);
      } else if (a.state === 'flee') { a.v = damp(a.v, a.kind === 'deer' ? 9.5 : 5, 4, dt); if (a.t < 0) a.state = 'idle'; }
      else if (a.t < 0) {
        a.state = Math.random() < 0.5 ? 'walk' : 'idle';
        a.t = 2 + Math.random() * 5;
        if (a.state === 'walk') { a.tx = a.heading + (Math.random() - 0.5) * 2.6; }
      }
      if (a.state === 'walk') { a.heading = dampAngle(a.heading, a.tx, 2, dt); a.v = damp(a.v, { pigeon: 0.35, duck: 0.5, swan: 0.45, stork: 0.5, deer: 0.8, cat: 0.7, dog: 1, horse: 1 }[a.kind], 3, dt); }
      else if (a.state === 'idle') a.v = damp(a.v, 0, 5, dt);
      const nx = a.pos.x + Math.sin(a.heading) * a.v * dt, nz = a.pos.z + Math.cos(a.heading) * a.v * dt;
      if (wat && a.state !== 'fly') { const l = this.water.level(nx, nz); if (l === null || l - this.map.height(nx, nz) < 0.2) (a.heading += 2.4), (a.tx = a.heading), (a.v *= 0.5); else (a.pos.x = nx), (a.pos.z = nz), (a.pos.y = l - 0.03); }
      else if (a.state !== 'fly' && this.map.coverAt(nx, nz) === Cover.building) (a.heading += 2), (a.tx = a.heading);
      else { a.pos.x = nx; a.pos.z = nz; if (a.state !== 'fly') a.pos.y = this.map.height(nx, nz); }
      a.u.uHead.value = damp(a.u.uHead.value, a.state === 'idle' && a.kind !== 'swan' && Math.sin(a.t * 1.3 + a.u.uPhase.value * 0.1) > 0 ? lerp(0.5, 0.9, 0.5) : 0, 4, dt);
      a.sync(dt);
    }
  }
}
export const dogVariant = () => pick(Math.random, [0, 1, 2, 3, 4]);
