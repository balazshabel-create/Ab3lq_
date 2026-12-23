import * as THREE from 'three';
import { GridIndex } from '../core/grid';
import { hash2, rng, segDist2 } from '../core/math';
import { Cover } from './cover';
import { groundUniforms } from './ground';
import type { WorldIndex } from './index';
import { type G, Kit, textPlane, V } from './kit';
import { EF, type MapData, RC } from './mapdata';
import { CAT_INFO, type Place, type Places } from './places';
import type { Collider, Surfaces } from './surfaces';
import type { TileListener } from './terrain';

export const propUniforms = { uLamp: { value: 0 } };

/** Vertex coloured material whose uv.x marks parts that glow at night. */
export function propMaterial(rough = 0.8, metal = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = propUniforms.uLamp;
    sh.uniforms.uSnow = groundUniforms.uSnow;
    sh.vertexShader = 'varying float vGl, vUpp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGl = uv.x; vUpp = normal.y;');
    sh.fragmentShader = 'varying float vGl, vUpp; uniform float uLamp, uSnow;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.87, 0.92), uSnow * smoothstep(0.55, 0.9, vUpp) * 0.9);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGl * uLamp * 3.2;');
  };
  return m;
}

export interface Item { x: number; y: number; z: number; a: number; s: number }
/** Streamed instancing for one prop model. */
class PropSet {
  grid = new GridIndex(64);
  items: Item[] = [];
  mesh: THREE.InstancedMesh;
  constructor(geo: G, mat: THREE.Material, readonly cap: number, readonly radius: number, readonly solid = 0, readonly h = 1, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
  }
  add(x: number, y: number, z: number, a = 0, s = 1): Item {
    const it = { x, y, z, a, s }, id = this.items.push(it) - 1;
    this.grid.insert(id, x, z, x, z);
    return it;
  }
  /** closest item within r metres */
  closest(x: number, z: number, r: number): Item | null {
    let b: Item | null = null, d = r * r;
    for (const id of this.grid.near(x, z, r)) { const i = this.items[id], q = (i.x - x) ** 2 + (i.z - z) ** 2; if (q < d) (d = q), (b = i); }
    return b;
  }
  refresh(px: number, pz: number, k: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), R = this.radius * k;
    let n = 0;
    for (const id of this.grid.near(px, pz, R)) {
      const i = this.items[id];
      if ((i.x - px) ** 2 + (i.z - pz) ** 2 > R * R || n >= this.cap) continue;
      this.mesh.setMatrixAt(n++, m.compose(P.set(i.x, i.y, i.z), q.setFromAxisAngle(up, i.a), S.setScalar(i.s)));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function fenceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 256, H = 128, R = 6;
  c.width = W;
  c.height = H * R;
  const g = c.getContext('2d')!, r = rng(8);
  // 0 wooden pickets
  for (let x = 0; x < W; x += 16) { const v = 118 + r() * 40; g.fillStyle = `rgb(${v},${v * 0.76},${v * 0.52})`; g.beginPath(); g.moveTo(x + 1, H); g.lineTo(x + 1, 14); g.lineTo(x + 7, 4); g.lineTo(x + 13, 14); g.lineTo(x + 13, H); g.fill(); }
  g.fillStyle = '#7a5a3a';
  for (const y of [34, 92]) g.fillRect(0, y, W, 9);
  // 1 hedge
  g.fillStyle = '#39461f';
  g.fillRect(0, H + 4, W, H - 4);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `hsl(${74 + r() * 22},${28 + r() * 18}%,${14 + r() * 24}%)`; g.beginPath(); g.ellipse(r() * W, H + 6 + r() * (H - 8), 3 + r() * 5, 2 + r() * 3, r() * 3, 0, 7); g.fill(); }
  // 2 plastered wall with cap
  g.fillStyle = '#cfc6b4';
  g.fillRect(0, 2 * H, W, H);
  for (let i = 0; i < 900; i++) (g.fillStyle = `rgba(${r() > 0.5 ? '255,250,240' : '90,80,66'},.1)`), g.fillRect(r() * W, 2 * H + r() * H, 6, 5);
  g.fillStyle = '#9a5a44';
  g.fillRect(0, 2 * H, W, 11);
  g.fillStyle = 'rgba(70,64,56,.4)';
  g.fillRect(0, 3 * H - 16, W, 16);
  // 3 guard rail
  g.fillStyle = '#b8bec4';
  g.fillRect(0, 3 * H + 8, W, 46);
  g.fillStyle = '#8b9298';
  g.fillRect(0, 3 * H + 22, W, 8);
  g.fillRect(0, 3 * H + 40, W, 6);
  g.fillStyle = '#7e858b';
  g.fillRect(60, 3 * H + 8, 12, H);
  g.fillRect(188, 3 * H + 8, 12, H);
  // 4 wire mesh
  g.strokeStyle = '#7f9484';
  g.lineWidth = 2;
  for (let x = -H; x < W + H; x += 13) { g.beginPath(); g.moveTo(x, 4 * H + 8); g.lineTo(x + H, 5 * H); g.moveTo(x + H, 4 * H + 8); g.lineTo(x, 5 * H); g.save(); g.clip(new Path2D(`M0 ${4 * H + 6}h${W}v${H - 6}h-${W}z`)); g.stroke(); g.restore(); }
  g.fillStyle = '#4f6a56';
  g.fillRect(0, 4 * H + 6, W, 5);
  g.fillRect(0, 4 * H + 6, 10, H);
  g.fillRect(128, 4 * H + 6, 10, H);
  // 5 metal bars on a plinth
  g.fillStyle = '#b9b1a2';
  g.fillRect(0, 6 * H - 44, W, 44);
  g.fillStyle = '#c9c2b4';
  g.fillRect(0, 6 * H - 46, W, 7);
  g.fillStyle = '#2f3338';
  for (let x = 4; x < W; x += 14) g.fillRect(x, 5 * H + 10, 5, H - 50);
  g.fillRect(0, 5 * H + 18, W, 6);
  g.fillStyle = '#a89f8e';
  g.fillRect(0, 5 * H + 2, 22, H);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const FH = [1.15, 1.35, 1.5, 0.78, 1.45, 1.35];

interface Tile { mesh: THREE.Mesh | null; segs: number[]; grid: GridIndex; x0: number; z0: number }

export interface Seat { x: number; y: number; z: number; a: number; used?: boolean }
export interface Pitch { sport: string; name: string; x: number; z: number; a: number; len: number; wid: number; goals: { x: number; z: number; a: number; y: number }[] }

export class Props implements TileListener {
  group = new THREE.Group();
  sets: Record<string, PropSet> = {};
  mat = propMaterial();
  seats: Seat[] = [];
  seatGrid = new GridIndex(32);
  pitches: Pitch[] = [];
  playgrounds: { x: number; z: number }[] = [];
  /** street light heads for the few real lights that follow the player */
  lampHeads = new GridIndex(32);
  heads: { x: number; y: number; z: number }[] = [];
  private fenceMat: THREE.MeshLambertMaterial;
  private tiles = new Map<string, Tile>();
  private last = new THREE.Vector3(1e9, 0, 0);
  private signs = new Map<number, THREE.Group>();
  quality = 1;

  constructor(private map: MapData, private idx: WorldIndex, private surf: Surfaces, private places: Places) {
    // furniture right in front of the lens dissolves instead of filling the screen
    this.mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (length(vViewPosition) < 0.95 + 0.6 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`);
    };
    this.fenceMat = new THREE.MeshLambertMaterial({ map: fenceTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
    this.defineModels();
    this.placeAll();
    this.wires();
    this.swimmingPools();
    for (const s of Object.values(this.sets)) this.group.add(s.mesh);
    surf.dynamic.push((x, z, r, o) => this.fenceColliders(x, z, r, o));
  }

  // ---------------------------------------------------------------------------------- models
  private defineModels() {
    const def = (id: string, cap: number, R: number, solid: number, h: number, f: (k: Kit) => void, shadow = true) => {
      const k = new Kit();
      f(k);
      this.sets[id] = new PropSet(k.geo(), this.mat, cap, R, solid, h, shadow);
    };
    const wood = 0x8a6440, steel = 0x59636b, dark = 0x33383d;
    def('lamp', 420, 380, 0.12, 6, (k) => { // street light, arm towards +z
      k.cyl(0, 0, 0, 0.1, 0.06, 6.4, 0x8d9499, 8).beam(V(0, 6.35, 0), V(0, 6.75, 1.3), 0.07, 0.07, 0x8d9499).box(0, 6.8, 1.45, 0.26, 0.12, 0.62, 0x70787e);
      k.glow = 1;
      k.box(0, 6.73, 1.45, 0.2, 0.04, 0.5, 0xffe2b0);
    }, false);
    def('lampPark', 160, 240, 0.1, 3.4, (k) => {
      k.cyl(0, 0, 0, 0.09, 0.05, 3.3, dark, 8).cyl(0, 3.72, 0, 0.26, 0.05, 0.16, dark, 12);
      k.glow = 1;
      k.cyl(0, 3.3, 0, 0.12, 0.2, 0.42, 0xffe2b0, 10);
    }, false);
    def('pole', 260, 420, 0.16, 7, (k) => k.cyl(0, 0, 0, 0.17, 0.1, 8.2, 0x9b8f80, 7).box(0, 7.9, 0, 1.7, 0.12, 0.12, 0x6f655a).cyl(-0.75, 7.95, 0, 0.05, 0.05, 0.2, 0x5a3a2a, 6).cyl(0.75, 7.95, 0, 0.05, 0.05, 0.2, 0x5a3a2a, 6), false);
    def('pylon', 50, 1500, 1.8, 3, (k) => {
      const c = 0x8d979c, H = 24;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam(V(a * 1.9, 0, b * 1.9), V(a * 0.4, H, b * 0.4), 0.16, 0.16, c);
      for (let i = 0; i < 6; i++) { const t = i / 6, r = 1.9 - 1.5 * t, u = (i + 1) / 6, q = 1.9 - 1.5 * u; for (const [a, b, d, e] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) k.beam(V(a * r, H * t, b * r), V(d * q, H * u, e * q), 0.08, 0.08, c); }
      for (const [y, w] of [[16.5, 5], [20, 4], [23, 2.6]]) for (const s of [-1, 1]) k.beam(V(0, y + 0.5, 0), V(s * w, y, 0), 0.12, 0.16, c).beam(V(s * w, y, 0), V(s * w, y - 1, 0), 0.08, 0.08, 0x4a3a32);
    }, false);
    def('mast', 120, 700, 0.2, 6, (k) => k.cyl(0, -0.4, 0, 0.17, 0.12, 7.4, 0x9aa1a4, 8).beam(V(0, 6.4, 0), V(0, 6.9, 3.1), 0.07, 0.07, 0x7c8488).beam(V(0, 5.4, 0), V(0, 5.6, 2.9), 0.05, 0.05, 0x7c8488), false);
    def('bench', 90, 160, 0, 0, (k) => { // sitter faces +z
      for (const z of [-0.12, 0.06, 0.24]) k.box(0, 0.45, z, 1.7, 0.05, 0.14, wood);
      for (const y of [0.66, 0.84]) k.box(0, y, -0.27, 1.7, 0.13, 0.04, wood, 0, 0, -0.16);
      for (const x of [-0.65, 0.65]) k.box(x, 0.22, 0.05, 0.07, 0.44, 0.42, dark).box(x, 0.62, -0.25, 0.06, 0.6, 0.05, dark, 0, 0, -0.16);
    });
    def('bin', 60, 110, 0.24, 1, (k) => k.cyl(0, 0.1, 0, 0.2, 0.24, 0.72, 0x3f5a46, 10).cyl(0, 0, 0, 0.05, 0.05, 1.05, dark, 6).cyl(0, 0.95, 0, 0.27, 0.05, 0.12, dark, 10));
    def('stop', 70, 260, 0.06, 2, (k) => k.cyl(0, 0, 0, 0.035, 0.035, 2.7, 0xb7bcc0, 6).box(0, 2.45, 0, 0.5, 0.5, 0.04, 0x1f5fae).box(0, 2.45, 0.025, 0.34, 0.2, 0.02, 0xffffff).box(0, 1.55, 0.04, 0.34, 0.48, 0.03, 0xe9e6dc));
    def('shelter', 40, 300, 0, 0, (k) => { // open towards +z
      const g = 0x9fb6c0;
      for (const x of [-1.7, 1.7]) for (const z of [-0.7, 0.6]) k.box(x, 1.15, z, 0.08, 2.3, 0.08, steel);
      k.box(0, 2.38, 0, 3.8, 0.1, 1.7, 0x2f5a86).box(0, 1.25, -0.72, 3.4, 1.7, 0.03, g).box(-1.72, 1.25, -0.05, 0.03, 1.7, 1.2, g);
      k.box(0, 0.45, -0.42, 2.8, 0.06, 0.4, wood).box(-1.1, 0.22, -0.42, 0.06, 0.44, 0.3, dark).box(1.1, 0.22, -0.42, 0.06, 0.44, 0.3, dark).box(1.74, 1.4, -0.1, 0.06, 1.5, 1.0, 0xf0ede2);
    });
    def('cross', 30, 260, 0.4, 2, (k) => k.box(0, 0.35, 0, 1.0, 0.7, 1.0, 0xb9ae98).box(0, 0.95, 0, 0.6, 0.6, 0.6, 0xc9bfa8).box(0, 2.4, 0, 0.22, 2.6, 0.2, 0xc9bfa8).box(0, 3.0, 0, 1.2, 0.22, 0.2, 0xc9bfa8));
    def('shrine', 12, 260, 0.6, 2, (k) => { k.box(0, 0.3, 0, 1.3, 0.6, 1.2, 0xb9ae98).box(0, 1.6, 0, 1.0, 2.0, 0.9, 0xf0e8d6).box(0, 1.75, 0.44, 0.56, 1.0, 0.06, 0x3b4a66).box(0, 1.55, 0.48, 0.2, 0.6, 0.05, 0xe8e2d2); k.add(new THREE.ConeGeometry(0.95, 0.8, 4).rotateY(Math.PI / 4), 0x8c4632, new THREE.Matrix4().makeTranslation(0, 3.0, 0)); });
    def('board', 40, 170, 0.1, 2, (k) => k.box(-0.75, 0.95, 0, 0.1, 1.9, 0.1, wood).box(0.75, 0.95, 0, 0.1, 1.9, 0.1, wood).box(0, 1.35, 0, 1.5, 0.95, 0.06, 0xdfe6d2).box(-0.25, 1.4, 0.035, 0.7, 0.6, 0.01, 0x7fa06a).box(0.42, 1.35, 0.035, 0.5, 0.7, 0.01, 0xf6f3e8).box(0, 2.0, 0, 1.9, 0.08, 0.6, 0x6d4b36));
    def('guide', 30, 170, 0.08, 2, (k) => k.box(0, 1.2, 0, 0.12, 2.4, 0.12, wood).box(0.45, 2.15, 0, 0.9, 0.2, 0.04, 0xf2efe2, 0.3).box(-0.4, 1.85, 0, 0.8, 0.2, 0.04, 0xf2efe2, -0.4).box(0.75, 2.15, -0.2, 0.18, 0.12, 0.05, 0x2d6fb5, 0.3));
    def('hunting', 12, 500, 0.8, 3, (k) => { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam(V(a * 1.1, 0, b * 1.1), V(a * 0.8, 3.4, b * 0.8), 0.13, 0.13, 0x6f5236); k.box(0, 3.4, 0, 1.9, 0.1, 1.9, 0x7f6040).box(0, 4.1, -0.9, 1.9, 1.3, 0.06, 0x7f6040).box(0.9, 4.0, 0, 0.06, 1.1, 1.8, 0x7f6040).box(-0.9, 4.0, 0, 0.06, 1.1, 1.8, 0x7f6040).box(0, 3.8, 0.9, 1.9, 0.7, 0.06, 0x7f6040).box(0, 5.4, 0, 2.3, 0.1, 2.3, 0x4f4236, 0, 0, 0.12); });
    def('spring', 10, 160, 0.7, 1, (k) => k.box(0, 0.4, -0.5, 1.8, 1.1, 0.5, 0xa89a80).box(0, 0.2, 0.2, 1.4, 0.4, 0.9, 0xb7aa90).box(0, 0.38, 0.2, 1.1, 0.06, 0.6, 0x5a8496).cyl(0, 0.62, -0.2, 0.05, 0.05, 0.08, dark, 6));
    def('swing', 12, 170, 0, 0, (k) => { const c = 0xc23b2e; for (const x of [-1.9, 1.9]) k.beam(V(x, 0, -0.8), V(x, 2.4, 0), 0.09, 0.09, c).beam(V(x, 0, 0.8), V(x, 2.4, 0), 0.09, 0.09, c); k.beam(V(-1.9, 2.4, 0), V(1.9, 2.4, 0), 0.09, 0.09, 0xe0b02e); for (const x of [-0.8, 0.8]) { for (const d of [-0.22, 0.22]) k.beam(V(x + d, 2.4, 0), V(x + d, 0.5, 0.1), 0.02, 0.02, 0x555555); k.box(x, 0.48, 0.1, 0.5, 0.05, 0.22, 0x2d2d2d); } });
    def('slide', 12, 170, 0.5, 2, (k) => { const c = 0x2f7ab0; for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) k.box(a, 1.3, b, 0.1, 2.6, 0.1, wood); k.box(0, 1.5, 0, 1.1, 0.08, 1.1, 0xb98a52).beam(V(0, 1.55, 0.5), V(0, 0.25, 2.9), 0.6, 0.05, 0xe2b52e).beam(V(-0.32, 1.7, 0.5), V(-0.32, 0.4, 2.9), 0.05, 0.2, c).beam(V(0.32, 1.7, 0.5), V(0.32, 0.4, 2.9), 0.05, 0.2, c); for (let i = 0; i < 5; i++) k.box(0, 0.25 + i * 0.28, -0.62 - (4 - i) * 0.1, 0.8, 0.06, 0.1, c); k.add(new THREE.ConeGeometry(0.95, 0.7, 4).rotateY(Math.PI / 4), 0xc23b2e, new THREE.Matrix4().makeTranslation(0, 2.95, 0)); });
    def('climb', 12, 170, 0.7, 1, (k) => { for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; k.beam(V(Math.cos(a) * 1.5, 0, Math.sin(a) * 1.5), V(0, 2.2, 0), 0.06, 0.06, i % 2 ? 0x3f9a5a : 0xe0b02e); for (const t of [0.35, 0.65]) k.beam(V(Math.cos(a) * 1.5 * (1 - t), 2.2 * t, Math.sin(a) * 1.5 * (1 - t)), V(Math.cos(a + 1.047) * 1.5 * (1 - t), 2.2 * t, Math.sin(a + 1.047) * 1.5 * (1 - t)), 0.03, 0.03, 0x8a5a3a); } });
    def('goal', 30, 260, 0, 0, (k) => { // opening towards +z, 7.3 x 2.4
      const w = 0xf4f4f2; for (const x of [-3.66, 3.66]) k.box(x, 1.22, 0, 0.12, 2.44, 0.12, w).beam(V(x, 2.4, 0), V(x, 0, -1.9), 0.05, 0.05, w); k.box(0, 2.44, 0, 7.44, 0.12, 0.12, w).box(0, 0.04, -1.9, 7.3, 0.05, 0.05, w);
      for (let i = 0; i <= 14; i++) k.beam(V(-3.66 + i * 0.523, 2.4, 0), V(-3.66 + i * 0.523, 0, -1.9), 0.012, 0.012, 0xd8d8d8); for (let i = 1; i < 6; i++) k.beam(V(-3.66, 2.4 - i * 0.4, -i * 0.316), V(3.66, 2.4 - i * 0.4, -i * 0.316), 0.012, 0.012, 0xd8d8d8);
    });
    def('hoop', 24, 200, 0.15, 3, (k) => { // ring towards +z
      k.box(0, 1.7, -0.9, 0.16, 3.4, 0.16, steel).beam(V(0, 3.2, -0.9), V(0, 3.4, -0.1), 0.1, 0.1, steel).box(0, 3.5, 0, 1.8, 1.1, 0.05, 0xf4f2ea).box(0, 3.33, 0.03, 0.6, 0.45, 0.01, 0xc23b2e).box(0, 3.33, 0.035, 0.5, 0.36, 0.01, 0xf4f2ea);
      k.add(new THREE.TorusGeometry(0.23, 0.02, 6, 16).rotateX(Math.PI / 2), 0xe0582e, new THREE.Matrix4().makeTranslation(0, 3.05, 0.28)); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; k.beam(V(Math.cos(a) * 0.23, 3.05, 0.28 + Math.sin(a) * 0.23), V(Math.cos(a) * 0.14, 2.65, 0.28 + Math.sin(a) * 0.14), 0.012, 0.012, 0xf0f0f0); }
    });
    def('net', 12, 200, 0, 0, (k) => { for (const x of [-5.4, 5.4]) k.box(x, 0.55, 0, 0.09, 1.1, 0.09, dark); k.box(0, 0.98, 0, 10.8, 0.07, 0.03, 0xf6f6f6); for (let i = 0; i < 36; i++) k.box(-5.3 + i * 0.3, 0.5, 0, 0.015, 0.95, 0.015, 0x444444); for (let i = 0; i < 4; i++) k.box(0, 0.2 + i * 0.22, 0, 10.7, 0.015, 0.015, 0x444444); });
    def('grave', 420, 130, 0.4, 0.7, (k) => k.box(0, 0.12, 0.7, 0.95, 0.24, 1.9, 0x8d8a86).box(0, 0.62, -0.25, 0.9, 1.1, 0.16, 0x5d5a58).box(0, 0.7, -0.16, 0.6, 0.5, 0.01, 0xb8a878).box(0.2, 0.34, 0.5, 0.22, 0.2, 0.22, 0xb0503a).box(-0.2, 0.32, 0.9, 0.16, 0.16, 0.16, 0xd8c45a));
    def('terrace', 40, 150, 0.6, 1, (k) => { k.cyl(0, 0, 0, 0.05, 0.05, 2.35, 0xd8d2c4, 6).cyl(0, 0.7, 0, 0.5, 0.5, 0.05, wood, 14); k.add(new THREE.ConeGeometry(1.5, 0.55, 8), 0xb8433a, new THREE.Matrix4().makeTranslation(0, 2.45, 0)); for (const s of [-1, 1]) k.box(0, 0.44, s * 0.85, 0.44, 0.05, 0.42, dark).box(0, 0.75, s * 1.05, 0.44, 0.5, 0.04, dark).box(-0.18, 0.22, s * 0.85, 0.04, 0.44, 0.38, dark).box(0.18, 0.22, s * 0.85, 0.04, 0.44, 0.38, dark); });
    def('atm', 12, 200, 0, 0, (k) => { k.box(0, 1.1, 0.12, 0.86, 1.9, 0.3, 0x2c4f7c).box(0, 1.35, 0.29, 0.42, 0.32, 0.02, 0x9fd0e8).box(0, 1.02, 0.32, 0.4, 0.06, 0.12, 0xb8bec4); k.glow = 1; k.box(0, 1.92, 0.29, 0.7, 0.2, 0.02, 0xbfe2ff); });
    def('doorShop', 130, 190, 0, 0, (k) => { k.box(0, 1.15, 0.03, 1.7, 2.3, 0.1, 0x3a4046).box(-0.39, 1.12, 0.1, 0.68, 2.08, 0.03, 0x7d99a8).box(0.39, 1.12, 0.1, 0.68, 2.08, 0.03, 0x7d99a8).box(-0.1, 1.1, 0.15, 0.03, 0.5, 0.04, 0xd8d8d8).box(0.1, 1.1, 0.15, 0.03, 0.5, 0.04, 0xd8d8d8).box(0, 0.02, 0.5, 1.9, 0.06, 0.9, 0x8c8780); }, false);
    def('kiosk', 20, 260, 0, 0, (k) => { k.box(0, 1.15, -1.3, 2.8, 2.3, 2.2, 0xe5dcc6).box(0, 2.42, -1.2, 3.3, 0.14, 2.9, 0x9a3f32).box(0, 1.45, -0.18, 2.0, 0.9, 0.06, 0x3a4a54).box(0, 0.98, 0.05, 2.2, 0.06, 0.45, wood); });
    def('pump', 24, 220, 0.4, 1.5, (k) => { k.box(0, 0.08, 0, 1.3, 0.16, 2.6, 0xb9b6ae).box(0, 0.95, 0, 0.6, 1.6, 0.9, 0xe8e8e4).box(0.31, 1.25, 0, 0.02, 0.4, 0.6, 0x23333c).box(-0.31, 1.25, 0, 0.02, 0.4, 0.6, 0x23333c).box(0, 1.85, 0, 0.62, 0.22, 0.94, 0x1f7a4c); });
    def('charger', 20, 200, 0.25, 1.5, (k) => { k.box(0, 0.9, 0, 0.5, 1.8, 0.35, 0xf0f2f2); k.glow = 0.6; k.box(0, 1.35, 0.18, 0.3, 0.3, 0.01, 0x5ac8a8); });
    def('picnic', 30, 150, 0.8, 0.8, (k) => { k.box(0, 0.74, 0, 1.9, 0.07, 0.8, wood); for (const s of [-1, 1]) k.box(0, 0.44, s * 0.78, 1.9, 0.06, 0.28, wood); for (const x of [-0.7, 0.7]) k.beam(V(x, 0, -0.75), V(x, 0.72, 0.2), 0.09, 0.09, 0x6f5236).beam(V(x, 0, 0.75), V(x, 0.72, -0.2), 0.09, 0.09, 0x6f5236).box(x, 0.4, 0, 0.08, 0.08, 1.7, 0x6f5236); });
    def('pier', 14, 220, 0, 0, (k) => { k.box(0, 0.28, 2.6, 1.8, 0.1, 6.4, 0x8f6f48); for (const z of [0.4, 2.8, 5.4]) for (const x of [-0.8, 0.8]) k.cyl(x, -2.2, z, 0.09, 0.09, 2.9, 0x6f5236, 6); });
    def('bikes', 24, 160, 0.4, 0.8, (k) => { for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.38, 0.025, 6, 14, Math.PI).rotateY(Math.PI / 2), 0xb8bec4, new THREE.Matrix4().makeTranslation((i - 1.5) * 0.6, 0.4, 0)).box((i - 1.5) * 0.6, 0.2, 0.38, 0.05, 0.4, 0.05, 0xb8bec4).box((i - 1.5) * 0.6, 0.2, -0.38, 0.05, 0.4, 0.05, 0xb8bec4); });
  }

  /** Adds an item standing on the ground, with collision when the model is solid. */
  put(id: string, x: number, z: number, a = 0, y?: number, s = 1): Item {
    const p = this.sets[id], h = y ?? this.map.height(x, z), it = p.add(x, h, z, a, s);
    if (p.solid) this.surf.addCircle(x, z, p.solid * s, h - 1, h + p.h);
    return it;
  }
  private seat(x: number, z: number, a: number, y: number) {
    const id = this.seats.push({ x, y, z, a }) - 1;
    this.seatGrid.insert(id, x, z, x, z);
  }
  bench(x: number, z: number, a?: number) {
    if (a === undefined) {
      const e = this.idx.nearestEdge(x, z, (q) => q.cls >= RC.residential && q.cls < RC.rail, 40);
      a = e && e.d > 0.6 ? Math.atan2(e.x - x, e.z - z) : hash2(Math.round(x), Math.round(z)) * 6.28;
    }
    const y = this.map.height(x, z);
    this.put('bench', x, z, a);
    this.surf.addSeg(x - Math.cos(a) * 0.8, z + Math.sin(a) * 0.8, x + Math.cos(a) * 0.8, z - Math.sin(a) * 0.8, y - 0.5, y + 0.5, 0.22);
    for (const s of [-0.42, 0.42]) this.seat(x + Math.cos(a) * s + Math.sin(a) * 0.08, z - Math.sin(a) * s + Math.cos(a) * 0.08, a, y + 0.47);
  }
  private free(x: number, z: number, r = 1.2, b = 1) {
    return this.idx.roadGap(x, z, r + 0.5) >= r && this.idx.buildingGap(x, z, b + 0.5) >= b;
  }

  private placeAll() {
    const f = this.map.f, H = (x: number, z: number) => this.map.height(x, z);
    const head = (x: number, y: number, z: number) => { const i = this.heads.push({ x, y, z }) - 1; this.lampHeads.insert(i, x, z, x, z); };
    for (const l of f.lamps) { this.put('lampPark', l[0] / 10, l[1] / 10); head(l[0] / 10, H(l[0] / 10, l[1] / 10) + 3.5, l[1] / 10); }
    for (const l of f.street) { const x = l[0] / 10, z = l[1] / 10, a = (l[2] * Math.PI) / 180; if (this.idx.buildingGap(x, z, 0.6) < 0.4) continue; this.put('lamp', x, z, a); head(x + Math.sin(a) * 1.4, H(x, z) + 6.7, z + Math.cos(a) * 1.4); }
    // utility poles aligned with their line
    const dirAt = new Map<string, number>();
    for (const [, p] of f.power) for (let i = 0; i < p.length; i += 2) { const j = i + 2 < p.length ? i : i - 2; dirAt.set(`${p[i]},${p[i + 1]}`, Math.atan2(p[j + 2] - p[j], p[j + 3] - p[j + 1])); }
    for (const l of f.poles) this.put('pole', l[0] / 10, l[1] / 10, dirAt.get(`${l[0]},${l[1]}`) ?? 0);
    for (const l of f.towers) this.put('pylon', l[0] / 10, l[1] / 10, dirAt.get(`${l[0]},${l[1]}`) ?? 0);
    for (const l of f.benches) this.bench(l[0] / 10, l[1] / 10);
    for (const l of f.bins) this.put('bin', l[0] / 10, l[1] / 10);
    for (const l of f.crosses) { const x = l[0] / 10, z = l[1] / 10, e = this.idx.nearestEdge(x, z, () => true, 60); this.put(l[2] ? 'shrine' : 'cross', x, z, e ? Math.atan2(e.x - x, e.z - z) : 0); }
    for (const l of f.boards) { const x = l[0] / 10, z = l[1] / 10, e = this.idx.nearestEdge(x, z, () => true, 60); this.put(l[2] ? 'guide' : 'board', x, z, e ? Math.atan2(e.x - x, e.z - z) : 0); }
    for (const l of f.hunting) this.put('hunting', l[0] / 10, l[1] / 10);
    for (const l of f.springs) this.put('spring', l[0] / 10, l[1] / 10);
    for (const s of this.map.busStops) {
      const y = H(s.x, s.z);
      this.put('stop', s.x, s.z, s.face);
      const bx = s.x - Math.sin(s.face) * 1.5 + Math.cos(s.face) * 2.6, bz = s.z - Math.cos(s.face) * 1.5 - Math.sin(s.face) * 2.6;
      if (this.idx.buildingGap(bx, bz, 2.5) < 1.6 || this.idx.roadGap(bx, bz, 2) < 0.9) { if (this.free(bx, bz, 0.6, 0.8)) this.bench(bx, bz, s.face); continue; }
      const c = Math.cos(s.face), q = Math.sin(s.face), w = (lx: number, lz: number) => [bx + c * lx + q * lz, bz - q * lx + c * lz];
      this.put('shelter', bx, bz, s.face);
      const [ax, az] = w(-1.7, -0.72), [ex, ez] = w(1.75, -0.72), [gx, gz] = w(-1.72, 0.5), [hx, hz] = w(1.75, 0.4);
      this.surf.addSeg(ax, az, ex, ez, y - 1, y + 2.4);
      this.surf.addSeg(ax, az, gx, gz, y - 1, y + 2.4);
      this.surf.addSeg(ex, ez, hx, hz, y - 1, y + 2.4);
      for (const lx of [-0.9, 0, 0.9]) { const [sx, sz] = w(lx, -0.36); this.seat(sx, sz, s.face, H(bx, bz) + 0.48); }
    }
    this.areas();
    for (const p of this.map.pois) {
      if (p.kind === 'viewpoint') { for (let k = 0; k < 8; k++) { const a = k * 0.785, x = p.x + Math.sin(a) * 4.5, z = p.z + Math.cos(a) * 4.5; if (this.free(x, z, 0.8)) { const o = this.lowest(x, z); this.bench(x, z, o); break; } } }
      if (p.kind === 'picnic_site') { if (this.free(p.x, p.z, 0.8, 1)) this.put('picnic', p.x, p.z, hash2(p.id, 4) * 3); }
      if (p.kind === 'charging_station') for (let i = 0; i < 2; i++) this.put('charger', p.x + i * 2.6, p.z);
      if (p.kind === 'fuel') this.fuel(p.x, p.z, p.building);
      if (p.kind === 'fishing') for (let k = 0; k < 5; k++) this.pier(p.x, p.z, k);
    }
    for (const [x, z, n] of [[-1300, 1420, 9], [-1350, 1180, 9], [-1700, 1050, 3], [-619, 4014, 4], [-660, -2170, 2]]) for (let k = 0; k < n; k++) this.pier(x, z, k + 7);
    // squares and parks get extra seating, bins and lights
    const rr = rng(44);
    for (const [cx, cz, R, n] of [[0, 5, 34, 7], [-1170, 985, 26, 4], [960, -45, 24, 4], [560, 110, 60, 6], [820, -640, 24, 3], [552, 145, 45, 5], [-230, -174, 25, 3], [1452, 1100, 40, 4], [480, -500, 24, 3], [-930, 1240, 22, 2]])
      for (let k = 0, m = 0; k < 90 && m < n; k++) {
        const a = rr() * 6.283, d = Math.sqrt(rr()) * R, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, g = this.idx.roadGap(x, z, 4);
        if (g < 0.7 || g > 2.6 || this.idx.buildingGap(x, z, 2) < 1.6 || this.map.coverAt(x, z) === Cover.water) continue;
        m++;
        this.bench(x, z);
        if (m % 2) { const bx = x + 1.6; if (this.free(bx, z, 0.5, 0.6)) this.put('bin', bx, z); }
        if (m % 3 === 1) { const lx = x - 1.8; if (this.free(lx, z, 0.5, 0.6)) { this.put('lampPark', lx, z); head(lx, H(lx, z) + 3.5, z); } }
      }
    for (const p of this.places.list) {
      const a = Math.atan2(p.nx, p.nz);
      if (p.building >= 0) this.put('doorShop', p.dx, p.dz, a, p.y);
      else if (['fastfood', 'cafe', 'grocery'].includes(p.cat)) this.put('kiosk', p.dx, p.dz, a);
      if (['cafe', 'restaurant', 'pub', 'fastfood'].includes(p.cat)) for (const s of [-3.2, 3.2, -6]) { const x = p.x - p.nz * s + p.nx * 1.4, z = p.z + p.nx * s + p.nz * 1.4; if (this.free(x, z, 0.9, 1.3)) { this.put('terrace', x, z, a); for (const q of [-1, 1]) this.seat(x + Math.sin(a) * 0.8 * q, z + Math.cos(a) * 0.8 * q, a + (q > 0 ? Math.PI : 0), H(x, z) + 0.47); } }
      if (['grocery', 'gym', 'library', 'culture', 'school', 'post', 'bikes'].includes(p.cat)) { const x = p.x + p.nz * 3.4, z = p.z - p.nx * 3.4; if (this.free(x, z, 0.7, 0.8)) this.put('bikes', x, z, a); }
    }
    for (const m of this.places.atms) this.put('atm', m.x, m.z, Math.atan2(m.nx, m.nz), m.y);
    // catenary masts of the electrified main line
    let c = 0;
    for (const e of this.map.edges) {
      if (e.cls !== RC.rail || !(e.flags & EF.main) || e.deck) continue;
      for (let s = 20 + ((c++ * 13) % 20); s < e.len; s += 58) {
        let i = 0;
        while (i < e.cum.length - 2 && e.cum[i + 1] < s) i++;
        const t = (s - e.cum[i]) / (e.cum[i + 1] - e.cum[i]), dx = e.pts[i * 2 + 2] - e.pts[i * 2], dz = e.pts[i * 2 + 3] - e.pts[i * 2 + 1], L = Math.hypot(dx, dz), x = e.pts[i * 2] + dx * t, z = e.pts[i * 2 + 1] + dz * t;
        for (const q of [1, -1]) { const mx = x - (dz / L) * 3.1 * q, mz = z + (dx / L) * 3.1 * q; if (this.idx.roadGap(mx, mz, 2) > 0.8 && this.map.coverAt(mx, mz) !== Cover.water) { this.put('mast', mx, mz, Math.atan2(x - mx, z - mz), H(x, z)); break; } }
      }
    }
  }
  private lowest(x: number, z: number) {
    let b = 1e9, a = 0;
    for (let i = 0; i < 12; i++) { const q = (i / 12) * 6.283, h = this.map.height(x + Math.sin(q) * 25, z + Math.cos(q) * 25); if (h < b) (b = h), (a = q); }
    return a;
  }
  piers: { x: number; z: number; a: number; y: number; lake: string }[] = [];
  /** Wooden fishing piers: walk from the lake outwards until the shore is met. */
  private pier(cx: number, cz: number, k: number) {
    const a = k * 2.39996, isW = (x: number, z: number) => this.map.coverAt(x, z) === Cover.water;
    let inside = isW(cx, cz) ? 1 : 0;
    for (let d = 0; d < 420; d += 2) {
      const x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
      if (isW(x, z)) { inside++; continue; }
      if (inside > 12) {
        const lv = this.waterLevel(x - Math.sin(a) * 9, z - Math.cos(a) * 9);
        if (lv === null || this.map.height(x, z) - lv > 1.6 || this.idx.roadGap(x, z, 1) < 0.2) return;
        const px = x + Math.sin(a) * 0.5, pz = z + Math.cos(a) * 0.5, fa = a + Math.PI, y = Math.max(lv + 0.25, this.map.height(px, pz) - 0.1);
        this.put('pier', px, pz, fa, y);
        this.surf.addStrip(px, y + 0.33, pz, px + Math.sin(fa) * 5.8, y + 0.33, pz + Math.cos(fa) * 5.8, 0.95);
        this.piers.push({ x: px + Math.sin(fa) * 5.2, z: pz + Math.cos(fa) * 5.2, a: fa, y: y + 0.33, lake: '' });
        return;
      }
      if (!inside && d > 60) return;
      if (inside && inside <= 12) inside = 0;
    }
  }
  waterLevel(x: number, z: number): number | null {
    for (const w of this.map.f.water) {
      let c = false;
      const p = w.o;
      for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) if (p[i * 2 + 1] > z !== p[j * 2 + 1] > z && x < ((p[j * 2] - p[i * 2]) * (z - p[i * 2 + 1])) / (p[j * 2 + 1] - p[i * 2 + 1]) + p[i * 2]) c = !c;
      if (c) return w.l;
    }
    return null;
  }
  private fuel(x: number, z: number, b: number) {
    // look for the canopy ("roof" building) next to the marker
    let best: { cx: number; cz: number; roofAngle: number } | null = null, bd = 60;
    for (const id of this.idx.buildings.near(x, z, 60)) { const q = this.map.buildings[id]; const d = Math.hypot(q.cx - x, q.cz - z); if (q.type === 'roof' && d < bd) (bd = d), (best = q); }
    const c = best ?? { cx: x + 10, cz: z + 6, roofAngle: 0 };
    for (const i of [-1, 0, 1]) for (const j of [-1, 1]) { const px = c.cx + Math.cos(c.roofAngle) * i * 5.5 - Math.sin(c.roofAngle) * j * 2.8, pz = c.cz + Math.sin(c.roofAngle) * i * 5.5 + Math.cos(c.roofAngle) * j * 2.8; if (this.idx.buildingGap(px, pz, 0.4) > -2) this.put('pump', px, pz, -c.roofAngle + Math.PI / 2); }
    void b;
  }
  private areas() {
    for (const [kind, sport, , name, q] of this.map.f.areas) {
      const p = q.map((v) => v / 10), n = p.length / 2;
      let bx = 0, bz = 0, ba = 0, bl = 0, bw = 1e9, ar = 1e18;
      for (let i = 0; i < n; i++) { // oriented bounding box
        const j = (i + 1) % n, a = Math.atan2(p[j * 2 + 1] - p[i * 2 + 1], p[j * 2] - p[i * 2]), c = Math.cos(a), s = Math.sin(a);
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (let k = 0; k < n; k++) { const u = p[k * 2] * c + p[k * 2 + 1] * s, v = -p[k * 2] * s + p[k * 2 + 1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const A = (u1 - u0) * (v1 - v0);
        if (A < ar) { ar = A; const u = (u0 + u1) / 2, v = (v0 + v1) / 2; bx = u * c - v * s; bz = u * s + v * c; ba = a; bl = u1 - u0; bw = v1 - v0; }
      }
      if (bw > bl) { ba += Math.PI / 2; [bl, bw] = [bw, bl]; }
      const ux = Math.cos(ba), uz = Math.sin(ba);
      if (kind === 1) {
        const P: Pitch = { sport, name, x: bx, z: bz, a: ba, len: bl, wid: bw, goals: [] };
        const ends = (id: string, inset: number) => { for (const s of [-1, 1]) { const x = bx + ux * s * (bl / 2 - inset), z = bz + uz * s * (bl / 2 - inset), a = Math.atan2(-ux * s, -uz * s); const it = this.put(id, x, z, a); P.goals.push({ x, z, a, y: it.y }); } };
        if (/soccer|football/.test(sport) && bl > 24) ends('goal', 2.4);
        else if (sport === 'tennis') this.put('net', bx, bz, -ba + Math.PI / 2);
        else if (!sport || /basket|multi/.test(sport)) { if (bl > 9 && bl < 60) { P.sport = 'basketball'; ends('hoop', 1.4); } }
        this.pitches.push(P);
      }
      if (kind === 3) {
        this.playgrounds.push({ x: bx, z: bz });
        const S = ['swing', 'slide', 'climb'];
        S.forEach((id, k) => { const o = (k - 1) * Math.min(6, Math.max(4.2, bl * 0.28)); this.put(id, bx + ux * o, bz + uz * o, -ba + (k === 0 ? Math.PI / 2 : k)); });
        for (const s of [-1, 1]) this.bench(bx - uz * s * (bw / 2 - 1), bz + ux * s * (bw / 2 - 1), Math.atan2(uz * s, -ux * s));
      }
      if (kind === 5) {
        const pin = (x: number, z: number) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if (p[i * 2 + 1] > z !== p[j * 2 + 1] > z && x < ((p[j * 2] - p[i * 2]) * (z - p[i * 2 + 1])) / (p[j * 2 + 1] - p[i * 2 + 1]) + p[i * 2]) c = !c; return c; };
        const set = this.sets.grave;
        for (let u = -bl / 2; u < bl / 2; u += 1.75) for (let v = -bw / 2; v < bw / 2; v += 3.4) {
          const x = bx + ux * u - uz * v, z = bz + uz * u + ux * v, h = hash2(Math.round(x * 3), Math.round(z * 3));
          if (h < 0.2 || !pin(x, z) || !this.free(x, z, 1.1, 3)) continue;
          set.add(x, this.map.height(x, z), z, -ba, 0.85 + h * 0.3);
        }
      }
    }
    // a public basketball hoop and football cage next to the culture house park make the sports quests reachable everywhere
    if (!this.pitches.some((q) => q.sport === 'basketball' && Math.hypot(q.x, q.z) < 1800)) {
      const x = 540, z = 118, a = 0.4, P: Pitch = { sport: 'basketball', name: 'Füzes park', x, z, a, len: 16, wid: 10, goals: [] };
      const it = this.put('hoop', x + Math.cos(a) * 7, z + Math.sin(a) * 7, Math.atan2(-Math.cos(a), -Math.sin(a)));
      P.goals.push({ x: it.x, z: it.z, a: it.a, y: it.y });
      this.pitches.push(P);
    }
  }

  private wires() {
    const v: number[] = [];
    const span = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number) => {
      const N = 6;
      for (let i = 0; i < N; i++) for (const t of [i / N, (i + 1) / N]) v.push(ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t);
    };
    for (const [minor, p] of this.map.f.power)
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i] / 10, az = p[i + 1] / 10, bx = p[i + 2] / 10, bz = p[i + 3] / 10, L = Math.hypot(bx - ax, bz - az);
        if (L < 4 || L > 520) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L, ha = this.map.height(ax, az), hb = this.map.height(bx, bz);
        for (const [o, y] of minor ? [[-0.75, 8.12], [0.75, 8.12], [0, 8.2]] : [[-5, 15.5], [5, 15.5], [-4, 19], [4, 19], [0, 24]]) span(ax + nx * o, ha + y, az + nz * o, bx + nx * o, hb + y, bz + nz * o, Math.min(minor ? 1.4 : 7, L * 0.018));
      }
    for (const e of this.map.edges) if (e.cls === RC.rail && e.flags & EF.main) for (let i = 0; i + 3 < e.pts.length; i += 2) {
      const y = (j: number) => (e.deck ? e.deck[j] : this.map.height(e.pts[j * 2], e.pts[j * 2 + 1])) + 5.7;
      span(e.pts[i], y(i / 2), e.pts[i + 1], e.pts[i + 2], y(i / 2 + 1), e.pts[i + 3], 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2c3034, transparent: true, opacity: 0.6 }));
    l.frustumCulled = false;
    this.group.add(l);
  }
  private swimmingPools() {
    const k = new Kit(), w = new Kit();
    for (const q of this.map.f.pools) {
      const s = new THREE.Shape(), n = q.length / 2;
      let y = -1e9;
      for (let i = 0; i < n; i++) { const x = q[i * 2] / 10, z = q[i * 2 + 1] / 10; y = Math.max(y, this.map.height(x, z)); if (i) s.lineTo(x, -z); else s.moveTo(x, -z); }
      w.add(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), 0x4fb6d0, new THREE.Matrix4().makeTranslation(0, y + 0.1, 0));
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = V(q[i * 2] / 10, y + 0.08, q[i * 2 + 1] / 10), b = V(q[j * 2] / 10, y + 0.08, q[j * 2 + 1] / 10); if (a.distanceTo(b) > 0.2) k.beam(a, b, 0.5, 0.22, 0xd8d2c6); }
    }
    if (k.parts.length) this.group.add(w.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1 })), k.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })));
  }

  // ---------------------------------------------------------------------------------- fences, hedges, walls
  onTile(x0: number, z0: number, size: number, key: string) {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], ix: number[] = [], segs: number[] = [], grid = new GridIndex(16);
    const H = (x: number, z: number) => this.map.height(x, z);
    const panel = (ax: number, az: number, bx: number, bz: number, st: number, s0: number, solid = true) => {
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.2) return;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, h = FH[st], th = st === 1 ? 0.32 : st === 2 ? 0.13 : 0, ha = H(ax, az) - 0.06, hb = H(bx, bz) - 0.06, u0 = s0 / 2, u1 = (s0 + L) / 2;
      const V1 = 1 - (st + 0.985) / 6, V0 = 1 - (st + 0.02) / 6;
      const side = (o: number, sg: number) => {
        const b = pos.length / 3;
        pos.push(ax + nx * o - x0, ha, az + nz * o - z0, bx + nx * o - x0, hb, bz + nz * o - z0, bx + nx * o - x0, hb + h, bz + nz * o - z0, ax + nx * o - x0, ha + h, az + nz * o - z0);
        for (let i = 0; i < 4; i++) nor.push(nx * sg * 0.8, 0.6, nz * sg * 0.8);
        uv.push(u0, V1, u1, V1, u1, V0, u0, V0);
        ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
      };
      if (th) {
        side(th, 1);
        side(-th, -1);
        const b = pos.length / 3;
        pos.push(ax + nx * th - x0, ha + h, az + nz * th - z0, bx + nx * th - x0, hb + h, bz + nz * th - z0, bx - nx * th - x0, hb + h, bz - nz * th - z0, ax - nx * th - x0, ha + h, az - nz * th - z0);
        for (let i = 0; i < 4; i++) nor.push(0, 1, 0);
        uv.push(u0, V0 - 0.004, u1, V0 - 0.004, u1, V0 - 0.03, u0, V0 - 0.03);
        ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
      } else side(0, 1);
      if (solid) {
        const id = segs.length / 6;
        segs.push(ax, az, bx, bz, Math.min(ha, hb), th || 0.05);
        grid.insert(id, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz));
      }
    };
    const inT = (x: number, z: number) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
    for (const [k, p] of this.map.f.barriers) {
      let s = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i] / 10, az = p[i + 1] / 10, dx = p[i + 2] / 10 - ax, dz = p[i + 3] / 10 - az, L = Math.hypot(dx, dz);
        if (Math.max(ax, ax + dx) < x0 || Math.min(ax, ax + dx) > x0 + size || Math.max(az, az + dz) < z0 || Math.min(az, az + dz) > z0 + size) { s += L; continue; }
        const n = Math.max(1, Math.ceil(L / 4));
        for (let j = 0; j < n; j++) {
          const mx = ax + (dx * (j + 0.5)) / n, mz = az + (dz * (j + 0.5)) / n;
          if (inT(mx, mz) && (k === 3 || this.idx.roadGap(mx, mz, 0.5) > 0.1)) panel(ax + (dx * j) / n, az + (dz * j) / n, ax + (dx * (j + 1)) / n, az + (dz * (j + 1)) / n, k === 0 ? (p.length > 24 ? 4 : 0) : k, s + (L * j) / n);
        }
        s += L;
      }
    }
    // garden fences along the residential streets, with gates in front of the doors
    for (const id of this.idx.edges.query(x0, z0, x0 + size, z0 + size).slice()) {
      const e = this.map.edges[id];
      if (e.cls < RC.tertiary || e.cls > RC.living || e.flags & (EF.bridge | EF.tunnel)) continue;
      const P = e.pts, off = e.width / 2 + 2.3;
      const gates: number[] = [];
      for (let i = 0; i + 3 < P.length; i += 2) for (const b of this.idx.buildings.query(Math.min(P[i], P[i + 2]) - 26, Math.min(P[i + 1], P[i + 3]) - 26, Math.max(P[i], P[i + 2]) + 26, Math.max(P[i + 1], P[i + 3]) + 26)) {
        const q = this.map.buildings[b];
        if (q.type === 'shed') continue;
        const [d2, t] = segDist2(q.doorX, q.doorZ, P[i], P[i + 1], P[i + 2], P[i + 3]);
        if (d2 < 900 && t > 0 && t < 1) gates.push(P[i] + (P[i + 2] - P[i]) * t, P[i + 1] + (P[i + 3] - P[i + 1]) * t, q.doorX, q.doorZ);
      }
      for (const sd of [-1, 1]) for (let i = 0; i + 3 < P.length; i += 2) {
        const L = e.cum[i / 2 + 1] - e.cum[i / 2], ux = (P[i + 2] - P[i]) / L, uz = (P[i + 3] - P[i + 1]) / L, nx = -uz * sd, nz = ux * sd, n = Math.floor(L / 2.4);
        for (let j = 0; j < n; j++) {
          const s = ((j + 0.5) * L) / n, cx = P[i] + ux * s, cz = P[i + 1] + uz * s, mx = cx + nx * off, mz = cz + nz * off;
          if (!inT(mx, mz)) continue;
          const cv = this.map.coverAt(mx + nx * 3, mz + nz * 3);
          if (cv !== Cover.garden && cv !== Cover.building) continue;
          if (this.idx.roadGap(mx, mz, 2) < 1.35 || this.idx.buildingGap(mx, mz, 0.8) < 0.6) continue;
          let gate = false;
          for (let g = 0; g < gates.length && !gate; g += 4) gate = Math.hypot(gates[g] - cx, gates[g + 1] - cz) < 2.3 && (gates[g + 2] - cx) * nx + (gates[g + 3] - cz) * nz > 0;
          if (gate) continue;
          const plot = Math.floor((e.cum[i / 2] + s) / 21), h = hash2(e.id * 2 + (sd > 0 ? 1 : 0), plot);
          if (h > 0.9) continue;
          const st = h < 0.24 ? 0 : h < 0.38 ? 1 : h < 0.48 ? 2 : h < 0.68 ? 4 : 5, w = L / n / 2;
          panel(mx - ux * w, mz - uz * w, mx + ux * w, mz + uz * w, st, e.cum[i / 2] + s);
        }
      }
    }
    let mesh: THREE.Mesh | null = null;
    if (ix.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
      g.setIndex(ix);
      mesh = new THREE.Mesh(g, this.fenceMat);
      mesh.position.set(x0, 0, z0);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.tiles.set(key, { mesh, segs, grid, x0, z0 });
  }
  offTile(key: string) {
    const t = this.tiles.get(key);
    if (t?.mesh) this.group.remove(t.mesh), t.mesh.geometry.dispose();
    this.tiles.delete(key);
  }
  private fenceColliders(x: number, z: number, r: number, out: Collider[]) {
    for (const t of this.tiles.values()) {
      if (x + r < t.x0 - 4 || z + r < t.z0 - 4 || x - r > t.x0 + 324 || z - r > t.z0 + 324) continue;
      // low enough to vault with a jump
      for (const id of t.grid.near(x, z, r)) { const s = t.segs, o = id * 6; out.push({ k: 1, ax: s[o], az: s[o + 1], bx: s[o + 2], bz: s[o + 3], r: s[o + 5], y0: s[o + 4] - 1, y1: s[o + 4] + 0.62 }); }
    }
  }

  // ---------------------------------------------------------------------------------- shop signs
  private updateSigns(p: THREE.Vector3) {
    const want = new Set<number>();
    for (const q of this.places.near(p.x, p.z, 130)) want.add(q.id);
    for (const [id, m] of this.signs) if (!want.has(id)) {
      this.group.remove(m);
      this.signs.delete(id);
      for (const c of m.children as THREE.Mesh[]) { c.geometry.dispose(); const mt = c.material as THREE.MeshStandardMaterial; mt.map?.dispose(); mt.dispose(); }
    }
    let n = 0;
    for (const id of want) {
      if (this.signs.has(id) || n > 3) continue;
      n++;
      this.signs.set(id, this.makeSign(this.places.list[id]));
      this.group.add(this.signs.get(id)!);
    }
    return n > 3;
  }
  private makeSign(q: Place): THREE.Group {
    const c = CAT_INFO[q.cat], g = new THREE.Group(), w = Math.min(5, 1.4 + q.name.length * 0.17), m = textPlane(q.name, w, 0.62, c.color, '#f7f2e6'), mt = m.material as THREE.MeshStandardMaterial;
    mt.emissive.set(0xffffff);
    mt.emissiveMap = mt.map;
    mt.emissiveIntensity = 0;
    const free = q.building < 0;
    m.position.set(q.dx + q.nx * 0.12, q.y + (free ? 2.95 : 2.75), q.dz + q.nz * 0.12);
    m.rotation.y = Math.atan2(q.nx, q.nz);
    g.add(m);
    return g;
  }

  // ---------------------------------------------------------------------------------- per frame
  private glow!: THREE.InstancedMesh;
  private pending = false;
  update(p: THREE.Vector3, night: number) {
    propUniforms.uLamp.value = night > 0.35 ? 1 : 0;
    for (const s of this.signs.values()) ((s.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = night * 0.55;
    if (this.glow) (this.glow.material as THREE.MeshBasicMaterial).opacity = propUniforms.uLamp.value * 0.3;
    if (this.glow) this.glow.visible = night > 0.35;
    if (this.pending) this.pending = this.updateSigns(p);
    if (Math.hypot(p.x - this.last.x, p.z - this.last.z) < 14) return;
    this.last.copy(p);
    for (const s of Object.values(this.sets)) s.refresh(p.x, p.z, this.quality);
    this.pending = this.updateSigns(p);
    this.updateGlow(p);
  }
  private updateGlow(p: THREE.Vector3) {
    if (!this.glow) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!, q = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      q.addColorStop(0, 'rgba(255,214,150,1)');
      q.addColorStop(0.35, 'rgba(255,196,120,.5)');
      q.addColorStop(1, 'rgba(255,180,100,0)');
      g.fillStyle = q;
      g.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -24, fog: true }), 420);
      this.glow.frustumCulled = false;
      this.glow.renderOrder = 3;
      this.group.add(this.glow);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), nn = new THREE.Vector3(), o = { x: 0, y: 1, z: 0 };
    let n = 0;
    for (const id of this.lampHeads.near(p.x, p.z, 300)) {
      if (n >= 420) break;
      const h = this.heads[id], y = this.map.height(h.x, h.z), s = (h.y - y) * 3.1;
      this.map.normal(h.x, h.z, o);
      m.compose(new THREE.Vector3(h.x, y + 0.14, h.z), q.setFromUnitVectors(up, nn.set(o.x, o.y, o.z)), new THREE.Vector3(s, 1, s));
      this.glow.setMatrixAt(n++, m);
    }
    this.glow.count = n;
    this.glow.instanceMatrix.needsUpdate = true;
  }
  nearSeat(x: number, z: number, r = 1.6): Seat | null {
    let b: Seat | null = null, d = r * r;
    for (const id of this.seatGrid.near(x, z, r)) { const s = this.seats[id], q = (s.x - x) ** 2 + (s.z - z) ** 2; if (q < d && !s.used) (d = q), (b = s); }
    return b;
  }
}
