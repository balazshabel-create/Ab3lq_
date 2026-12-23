import * as THREE from 'three';
import { clamp, hash2, rng, type Rng } from '../core/math';
import { Kit, textPlane, V } from './kit';
import type { PlaceCat } from './places';

export type RoomKind = PlaceCat | 'home' | 'flat' | 'villa';
export type SpotAct = 'exit' | 'counter' | 'browse' | 'seat' | 'bed' | 'shower' | 'fridge' | 'cook' | 'wardrobe' | 'sofa' | 'tv' | 'desk' | 'train' | 'treadmill' | 'altar' | 'candle' | 'read' | 'exhibit' | 'stage' | 'lift' | 'bank' | 'horse' | 'switch' | 'piano';
export interface Spot { x: number; z: number; r: number; act: SpotAct; label: string; a: number; sub?: string; y?: number; data?: any }
interface Box { x0: number; x1: number; z0: number; z1: number }

/** Paints a repeating floor / wall texture. */
const tex = new Map<string, THREE.Texture>();
function texture(kind: string): THREE.Texture {
  let t = tex.get(kind);
  if (t) return t;
  const c = document.createElement('canvas'), S = 256, r = rng(kind.length * 77 + kind.charCodeAt(0));
  c.width = c.height = S;
  const g = c.getContext('2d')!, grey = (v: number) => `rgb(${v},${v},${v})`;
  g.fillStyle = grey(235);
  g.fillRect(0, 0, S, S);
  if (kind === 'wood') for (let i = 0; i < 8; i++) { const off = (i % 3) * 85; for (let j = -1; j < 3; j++) { const v = 188 + r() * 55; g.fillStyle = `rgb(${v},${v * 0.985},${v * 0.96})`; g.fillRect(j * 128 + off, i * 32, 126, 30.5); g.strokeStyle = `rgba(90,70,50,${0.08 + r() * 0.1})`; for (let q = 0; q < 5; q++) { const y = i * 32 + 4 + r() * 24; g.beginPath(); g.moveTo(j * 128 + off, y); g.bezierCurveTo(j * 128 + off + 40, y + r() * 5 - 2, j * 128 + off + 80, y + r() * 5 - 2, j * 128 + off + 126, y); g.stroke(); } } }
  else if (kind === 'tile') { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = grey(222 + r() * 22); g.fillRect(i * 64 + 1, j * 64 + 1, 62, 62); } }
  else if (kind === 'check') { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = grey((i + j) % 2 ? 236 : 120); g.fillRect(i * 64, j * 64, 64, 64); } }
  else if (kind === 'concrete' || kind === 'carpet' || kind === 'plaster') { const n = kind === 'plaster' ? 1500 : 9000, a = kind === 'plaster' ? 0.02 : 0.05; for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`; const s = kind === 'carpet' ? 2 : 2 + r() * 7; g.fillRect(r() * S, r() * S, s, s); } }
  else if (kind === 'stone') { for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const v = 190 + r() * 45; g.fillStyle = `rgb(${v},${v * 0.98},${v * 0.94})`; g.fillRect(((i * 64 + (j % 2) * 32) % 256) + 1, j * 85 + 1, 62, 83); } }
  else if (kind === 'metal') { for (let i = 0; i < 16; i++) { g.fillStyle = grey(i % 2 ? 235 : 205); g.fillRect(i * 16, 0, 16, S); } }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  tex.set(kind, t);
  return t;
}
const PROD = [0xc0392b, 0xe0a030, 0x2f7a4a, 0x2a5ea0, 0xf0ece0, 0x8a4a9a, 0xe07a2a, 0x3aa0a0, 0xd8d0b0, 0x7a2a2a];

/** One furnished room, built from a kit of parts. Origin in the middle of the front wall, +z leads inside. */
export class Room {
  group = new THREE.Group();
  spots: Spot[] = [];
  boxes: Box[] = [];
  clerk: { x: number; z: number; a: number } | null = null;
  guests: { x: number; z: number; a: number; sit: boolean }[] = [];
  bounds!: { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number };
  cooking = false;
  extra: THREE.Object3D[] = [];
  private kit = new Kit();
  private soft = new Kit();
  private shine = new Kit();
  private r: Rng;
  private windows: THREE.MeshBasicMaterial;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private lamps: THREE.PointLight[] = [];
  private glow: THREE.MeshStandardMaterial;

  constructor(readonly kind: RoomKind, readonly name: string, seed: number, readonly style = 0) {
    this.r = rng(seed * 131 + 7);
    this.windows = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.glow = new THREE.MeshStandardMaterial({ color: 0xfff4e0, emissive: 0xffe2b0, emissiveIntensity: 1.4 });
    this.sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
    this.hemi = new THREE.HemisphereLight(0xfff8ee, 0x8a7a68, 1.5);
    this.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }), cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97 }), met = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.7 });
    for (const [k, m] of [[this.kit, mat], [this.soft, cloth], [this.shine, met]] as [Kit, THREE.Material][]) if (k.parts.length) this.group.add(k.mesh(m));
    const b = this.bounds, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    this.sun.position.set(-w * 0.35, 7.5, -5);
    this.sun.target.position.set(0, 0, d * 0.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const c = this.sun.shadow.camera, R = Math.max(w, d) * 0.72;
    (c.left = -R), (c.right = R), (c.top = R), (c.bottom = -R), (c.near = 0.5), (c.far = 30);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.group.add(this.sun, this.sun.target, this.hemi);
  }

  // ------------------------------------------------------------------------------ shell
  private shell(W: number, D: number, H: number, floor: string, floorCol: number, wall: number, o: { win?: number; ceil?: number; dado?: number; rep?: number } = {}) {
    this.bounds = { minX: -W / 2, maxX: W / 2, minZ: 0, maxZ: D, maxY: H };
    const plane = (w: number, h: number, t: string, col: number, rep: number, m: THREE.Matrix4) => {
      const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / rep), uv.getY(i) * (h / rep));
      const q = new THREE.Mesh(g.applyMatrix4(m), new THREE.MeshStandardMaterial({ map: texture(t), color: col, roughness: t === 'tile' || t === 'stone' ? 0.45 : 0.85 }));
      q.receiveShadow = true;
      this.group.add(q);
      return q;
    }, R = (x: number, y: number, z: number, rx: number, ry: number) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z);
    plane(W, D, floor, floorCol, o.rep ?? (floor === 'wood' ? 2.2 : 2), R(0, 0, D / 2, -Math.PI / 2, 0));
    plane(W, D, 'plaster', o.ceil ?? 0xf6f3ec, 3, R(0, H, D / 2, Math.PI / 2, 0));
    plane(W, H, 'plaster', wall, 3, R(0, H / 2, D, 0, Math.PI));
    plane(D, H, 'plaster', wall, 3, R(-W / 2, H / 2, D / 2, 0, Math.PI / 2));
    plane(D, H, 'plaster', wall, 3, R(W / 2, H / 2, D / 2, 0, -Math.PI / 2));
    plane(W, H, 'plaster', wall, 3, R(0, H / 2, 0, 0, 0));
    const base = o.dado ?? 0xe8e2d6;
    this.kit.box(0, 0.05, D - 0.015, W, 0.1, 0.03, base).box(-W / 2 + 0.015, 0.05, D / 2, 0.03, 0.1, D, base).box(W / 2 - 0.015, 0.05, D / 2, 0.03, 0.1, D, base);
    // entrance door and shop windows in the front wall
    this.kit.box(0, 1.06, 0.03, 1.12, 2.12, 0.06, 0x5a4030).box(0, 1.05, 0.06, 0.94, 2.0, 0.05, 0x7a5a40).box(0, 1.45, 0.09, 0.62, 0.9, 0.02, 0xbfd4dc);
    this.shine.box(0.36, 1.02, 0.12, 0.13, 0.03, 0.05, 0xc8c4b8);
    this.spots.push({ x: 0, z: 0.55, r: 1.0, act: 'exit', label: 'Leave', a: Math.PI });
    const ww = o.win ?? 1.5;
    if (ww) for (const s of [-1, 1]) { const x = s * (W / 4 + 0.35), w = Math.min(ww, W / 2 - 1.1); if (w < 0.6) continue; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.35), this.windows); m.position.set(x, 1.6, 0.03); this.group.add(m); this.kit.box(x, 2.31, 0.05, w + 0.14, 0.08, 0.09, 0xf4f1ea).box(x, 0.89, 0.07, w + 0.2, 0.06, 0.16, 0xf4f1ea).box(x - w / 2 - 0.03, 1.6, 0.05, 0.08, 1.42, 0.08, 0xf4f1ea).box(x + w / 2 + 0.03, 1.6, 0.05, 0.08, 1.42, 0.08, 0xf4f1ea).box(x, 1.6, 0.045, 0.05, 1.35, 0.05, 0xf4f1ea); }
  }
  private lamp(x: number, z: number, H = this.bounds.maxY, power = 1) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.09, 16), this.glow);
    m.position.set(x, H - 0.06, z);
    this.group.add(m);
    if (this.lamps.length < 4) { const l = new THREE.PointLight(0xffe0b4, 9 * power, 11, 1.7); l.position.set(x, H - 0.45, z); this.group.add(l); this.lamps.push(l); }
  }
  private block(x: number, z: number, w: number, d: number) { this.boxes.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }); }

  // ------------------------------------------------------------------------------ furniture
  private counter(x: number, z: number, w: number, front: number, top: number, label: string, clerkBehind = 0.95, glass = false) {
    this.kit.box(x, 0.48, z, w, 0.96, 0.6, front).box(x, 0.99, z, w + 0.08, 0.06, 0.7, top);
    if (glass) { this.kit.box(x, 1.22, z + 0.08, w * 0.6, 0.02, 0.42, 0xe8eef0); for (let i = 0; i < Math.floor(w * 3); i++) this.soft.box(x - w * 0.27 + (i * w * 0.54) / Math.floor(w * 3), 1.07, z + 0.05 + (i % 2) * 0.12, 0.12, 0.07, 0.1, [0xc08a4a, 0xa86a34, 0xd8a860, 0x8a5230][i % 4], this.r()); this.shine.box(x - w * 0.3, 1.12, z + 0.08, 0.02, 0.22, 0.42, 0xd0d4d6).box(x + w * 0.3, 1.12, z + 0.08, 0.02, 0.22, 0.42, 0xd0d4d6); }
    this.kit.box(x + w * 0.38, 1.12, z, 0.3, 0.2, 0.3, 0x2a2c30).box(x + w * 0.38, 1.3, z + 0.05, 0.3, 0.2, 0.03, 0x20242a, 0, 0, -0.3);
    this.block(x, z, w, 0.7);
    this.clerk = { x, z: z + clerkBehind, a: Math.PI };
    this.spots.push({ x, z: z - 0.75, r: 1.35, act: 'counter', label, a: 0 });
  }
  private shelf(x: number, z: number, w: number, a: number, h = 1.9, col = 0xe4dfd2, dens = 1, pal = PROD) {
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z), tmp = new Kit(), d = 0.42;
    tmp.box(0, h / 2, -d / 2 + 0.02, w, h, 0.04, col).box(-w / 2, h / 2, 0, 0.04, h, d, col).box(w / 2, h / 2, 0, 0.04, h, d, col);
    for (let y = 0.14; y < h; y += 0.42) {
      tmp.box(0, y, 0, w, 0.03, d, col);
      if (y > h - 0.25) break;
      for (let q = -w / 2 + 0.1; q < w / 2 - 0.08;) { const c = pal[Math.floor(this.r() * pal.length)], sw = 0.08 + this.r() * 0.13, sh = 0.13 + this.r() * 0.19, n = 1 + Math.floor(this.r() * 3); for (let i = 0; i < n && q < w / 2 - 0.08; i++) { if (this.r() < dens) tmp.box(q, y + 0.015 + sh / 2, 0.06, sw * 0.92, sh, 0.24, c); q += sw; } }
    }
    for (const g of tmp.parts) this.kit.parts.push(g.applyMatrix4(m));
    const s = Math.abs(Math.sin(a)) > 0.7;
    this.block(x, z, s ? d + 0.06 : w, s ? w : d + 0.06);
  }
  private table(x: number, z: number, w = 0.8, d = 0.8, col = 0x9a6a42, seats = 2, cloth = 0, label = 'Sit down') {
    this.kit.box(x, 0.74, z, w, 0.05, d, col);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.kit.box(x + a * (w / 2 - 0.06), 0.36, z + b * (d / 2 - 0.06), 0.06, 0.72, 0.06, col);
    if (cloth) this.soft.box(x, 0.768, z, w * 0.62, 0.008, d * 1.01, cloth);
    this.soft.cyl(x, 0.77, z, 0.035, 0.045, 0.12, 0xe8e2d4, 8);
    this.soft.add(new THREE.IcosahedronGeometry(0.07), 0xc84a4a, new THREE.Matrix4().makeTranslation(x, 0.94, z));
    this.block(x, z, w, d);
    const S: [number, number, number][] = seats === 2 ? [[-w / 2 - 0.32, 0, Math.PI / 2], [w / 2 + 0.32, 0, -Math.PI / 2]] : [[-w / 4, -d / 2 - 0.32, 0], [w / 4, d / 2 + 0.32, Math.PI], [-w / 2 - 0.32, 0, Math.PI / 2], [w / 2 + 0.32, 0, -Math.PI / 2]];
    for (const [sx, sz, a] of S) this.chair(x + sx, z + sz, a, col, label);
  }
  private chair(x: number, z: number, a: number, col = 0x8a5a38, label = 'Sit down') {
    const c = Math.cos(a), s = Math.sin(a), P = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c];
    this.kit.box(x, 0.45, z, 0.42, 0.05, 0.42, col, a);
    for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) { const [px, pz] = P(lx, lz); this.kit.box(px, 0.22, pz, 0.04, 0.44, 0.04, col, a); }
    const [bx, bz] = P(0, -0.2);
    this.kit.box(bx, 0.72, bz, 0.42, 0.42, 0.035, col, a);
    this.spots.push({ x, z, r: 0.95, act: 'seat', label, a, y: 0.45 });
    this.guests.push({ x, z, a, sit: true });
  }
  private sofa(x: number, z: number, a: number, col: number, w = 2) {
    const t = new Kit();
    t.box(0, 0.24, 0, w, 0.36, 0.85, col).box(0, 0.6, -0.34, w, 0.5, 0.2, col).box(-w / 2 + 0.09, 0.42, 0, 0.18, 0.36, 0.85, col).box(w / 2 - 0.09, 0.42, 0, 0.18, 0.36, 0.85, col);
    for (const s of [-1, 1]) t.box(s * (w / 4 - 0.04), 0.46, 0.05, w / 2 - 0.2, 0.12, 0.62, new THREE.Color(col).multiplyScalar(1.12).getHex());
    t.box(-w * 0.3, 0.66, -0.16, 0.36, 0.34, 0.12, 0xd8a040, 0.1, 0.1, -0.25);
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z);
    for (const g of t.parts) this.soft.parts.push(g.applyMatrix4(m));
    const s = Math.abs(Math.sin(a)) > 0.7;
    this.block(x, z, s ? 0.85 : w, s ? w : 0.85);
    this.spots.push({ x: x + Math.sin(a) * 0.12, z: z + Math.cos(a) * 0.12, r: 1.4, act: 'sofa', label: 'Relax on the sofa', a, y: 0.5 });
  }
  private bed(x: number, z: number, a: number, w: number, col: number) {
    const t = new Kit();
    t.box(0, 0.2, 0, w, 0.3, 2.05, 0x7a5638).box(0, 0.42, 0, w - 0.06, 0.2, 1.98, 0xf4f0e8).box(0, 0.5, 0.28, w - 0.02, 0.1, 1.45, col).box(0, 0.6, -1.0, w, 0.85, 0.07, 0x6a4a30);
    for (const s of w > 1.2 ? [-1, 1] : [0]) t.box((s * w) / 4, 0.57, -0.72, 0.55, 0.12, 0.36, 0xffffff);
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z), s = Math.abs(Math.sin(a)) > 0.7;
    for (const g of t.parts) this.soft.parts.push(g.applyMatrix4(m));
    this.block(x, z, s ? 2.1 : w, s ? w : 2.1);
    this.spots.push({ x, z, r: 1.75, act: 'bed', label: 'Go to bed', a, y: 0.55, sub: 'sleep and save' });
  }
  private kitchen(x: number, z: number, w: number, a: number, col: number) {
    const t = new Kit(), s = Math.abs(Math.sin(a)) > 0.7;
    t.box(0, 0.44, 0, w, 0.88, 0.6, col).box(0, 0.9, 0, w + 0.03, 0.05, 0.64, 0x4a4440).box(-0.05, 1.72, -0.13, w - 0.1, 0.66, 0.34, col);
    for (let i = -w / 2 + 0.3; i < w / 2 - 0.1; i += 0.6) t.box(i, 0.46, 0.305, 0.55, 0.8, 0.02, new THREE.Color(col).multiplyScalar(1.07).getHex()).box(i + 0.2, 0.78, 0.33, 0.1, 0.02, 0.02, 0x8a8a88);
    t.box(w * 0.2, 0.935, 0, 0.56, 0.02, 0.48, 0x17181a).box(-w * 0.2, 0.93, 0, 0.5, 0.02, 0.4, 0xb8bcc0).box(-w * 0.2, 1.08, -0.2, 0.03, 0.28, 0.03, 0xb8bcc0).cyl(w * 0.2 - 0.12, 0.95, 0.08, 0.1, 0.11, 0.13, 0xb5322b, 12).box(w * 0.42, 1.02, -0.05, 0.16, 0.2, 0.14, 0xd8d0c0);
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z), f = (lx: number, lz: number) => V(lx, 0, lz).applyMatrix4(m);
    for (const g of t.parts) this.kit.parts.push(g.applyMatrix4(m));
    this.block(x, z, s ? 0.64 : w, s ? w : 0.64);
    const c = f(w * 0.2, 0.7), fr = f(w / 2 + 0.36, 0), fs = f(w / 2 + 0.36, 0.7);
    this.spots.push({ x: c.x, z: c.z, r: 0.9, act: 'cook', label: 'Cook a meal', a: a + Math.PI });
    this.kit.box(fr.x, 0.95, fr.z, 0.66, 1.9, 0.66, 0xe8eaec, a);
    this.shine.box(f(w / 2 + 0.12, 0.35).x, 1.2, f(w / 2 + 0.12, 0.35).z, 0.03, 0.5, 0.03, 0xb0b4b8, a);
    this.block(fr.x, fr.z, 0.66, 0.66);
    this.spots.push({ x: fs.x, z: fs.z, r: 0.85, act: 'fridge', label: 'Open the fridge', a: a + Math.PI });
  }
  private wardrobe(x: number, z: number, a: number, col = 0x9a7450) {
    const f = [Math.sin(a), Math.cos(a)], s = Math.abs(f[0]) > 0.7;
    this.kit.box(x, 1.02, z, 1.3, 2.04, 0.58, col, a).box(x + f[0] * 0.3, 1.02, z + f[1] * 0.3, 0.015, 1.94, 0.02, 0x4a3626, a);
    this.shine.box(x + f[0] * 0.31 + f[1] * 0.06, 1.05, z + f[1] * 0.31 - f[0] * 0.06, 0.02, 0.18, 0.03, 0xc8c4b8, a).box(x + f[0] * 0.31 - f[1] * 0.06, 1.05, z + f[1] * 0.31 + f[0] * 0.06, 0.02, 0.18, 0.03, 0xc8c4b8, a);
    this.block(x, z, s ? 0.6 : 1.3, s ? 1.3 : 0.6);
    this.spots.push({ x: x + f[0] * 0.8, z: z + f[1] * 0.8, r: 0.95, act: 'wardrobe', label: 'Change clothes', a: a + Math.PI });
  }
  private tv(x: number, z: number, a: number) {
    const f = [Math.sin(a), Math.cos(a)], s = Math.abs(f[0]) > 0.7;
    this.kit.box(x, 0.25, z, 1.5, 0.5, 0.4, 0x5a4232, a).box(x, 0.93, z, 1.2, 0.7, 0.05, 0x15171a, a);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.62), new THREE.MeshBasicMaterial({ color: 0x1c2830 }));
    m.position.set(x + f[0] * 0.03, 0.93, z + f[1] * 0.03);
    m.rotation.y = a;
    m.name = 'tv';
    this.group.add(m);
    this.block(x, z, s ? 0.4 : 1.5, s ? 1.5 : 0.4);
    this.spots.push({ x: x + f[0] * 0.8, z: z + f[1] * 0.8, r: 0.9, act: 'tv', label: 'Switch the TV', a: a + Math.PI });
  }
  private plant(x: number, z: number, s = 1) {
    this.soft.cyl(x, 0, z, 0.13 * s, 0.17 * s, 0.3 * s, 0xb0643c, 10);
    for (let i = 0; i < 9; i++) { const a = i * 0.7, l = 0.45 + this.r() * 0.4; this.soft.beam(V(x, 0.28 * s, z), V(x + Math.sin(a) * 0.28 * s, (0.3 + l) * s, z + Math.cos(a) * 0.28 * s), 0.07 * s, 0.015, [0x3a7a3a, 0x4a8a3e, 0x2f6a34][i % 3]); }
    this.block(x, z, 0.3, 0.3);
  }
  private rug(x: number, z: number, w: number, d: number, c: number, c2: number) { this.soft.box(x, 0.008, z, w, 0.014, d, c).box(x, 0.012, z, w - 0.3, 0.014, d - 0.3, c2).box(x, 0.016, z, w - 0.5, 0.014, d - 0.5, c); }
  private picture(x: number, y: number, z: number, a: number, w: number, h: number, seed: number) {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = Math.round((192 * h) / w);
    const g = c.getContext('2d')!, H = c.height, hue = hash2(seed, 3) * 360;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, `hsl(${200 + hue * 0.05} 45% 62%)`);
    sky.addColorStop(0.6, `hsl(${35 + hue * 0.03} 60% 80%)`);
    g.fillStyle = sky;
    g.fillRect(0, 0, 192, H);
    for (let k = 0; k < 3; k++) { g.fillStyle = `hsl(${70 + k * 18 + hue * 0.05} ${28 + k * 8}% ${46 - k * 11}%)`; g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= 192; i += 8) g.lineTo(i, H * (0.55 + k * 0.13) - Math.sin(i * 0.02 * (k + 1) + seed + k) * H * 0.09); g.lineTo(192, H); g.fill(); }
    if (seed % 3 === 0) { g.strokeStyle = '#5a3a2c'; g.lineWidth = 4; g.beginPath(); g.moveTo(10, H * 0.42); g.lineTo(182, H * 0.42); g.moveTo(10, H * 0.5); g.lineTo(182, H * 0.5); for (let i = 10; i < 182; i += 14) { g.moveTo(i, H * 0.42); g.lineTo(i + 7, H * 0.5); g.lineTo(i + 14, H * 0.42); } g.stroke(); g.fillStyle = '#b8a888'; for (const q of [6, 90, 176]) g.fillRect(q, H * 0.5, 12, H * 0.4); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }));
    m.position.set(x + Math.sin(a) * 0.035, y, z + Math.cos(a) * 0.035);
    m.rotation.y = a;
    this.group.add(m);
    this.kit.box(x + Math.sin(a) * 0.012, y, z + Math.cos(a) * 0.012, w + 0.08, h + 0.08, 0.02, 0x4a3524, a);
  }
  private sign(text: string, y: number, z: number, w: number, bg: string, fg = '#f6f1e4') { const m = textPlane(text, w, w * 0.16, bg, fg, 'bold 74px "Barlow Condensed", "Segoe UI", sans-serif'); m.position.set(0, y, z); m.rotation.y = Math.PI; this.group.add(m); }

  // ------------------------------------------------------------------------------ rooms
  private build() {
    const k = this.kind, r = this.r;
    switch (k) {
      case 'grocery': case 'pharmacy': case 'tobacco': case 'petshop': case 'gifts': case 'electronics': case 'hardware': case 'bikes': {
        const big = k === 'grocery' || k === 'hardware', W = big ? 12 : 8, D = big ? 11 : 7.5, pal = k === 'pharmacy' ? [0xf4f6f4, 0x3a9a5a, 0x4a8ac0, 0xe8e4da, 0xd85a5a] : k === 'hardware' ? [0xc56a12, 0x3a3e44, 0x8a8e94, 0x2a5ea0, 0xb5322b, 0xd8c030] : k === 'gifts' ? [0x9a5a3a, 0xc8a060, 0x4a6a8a, 0x8a3a4a, 0x5a7a4a, 0xe0d4b8] : PROD;
        this.shell(W, D, 3.1, k === 'hardware' ? 'concrete' : 'tile', k === 'hardware' ? 0xb8b4ac : 0xe8e4d8, k === 'pharmacy' ? 0xe4efe6 : 0xf0e8d8, { win: 2.4 });
        this.counter(W * 0.22, D - 1.9, big ? 3 : 2.4, k === 'pharmacy' ? 0xdce8de : 0x9a7048, 0xe0d8c8, 'Buy something');
        this.shelf(-W / 2 + 0.24, D * 0.5, D - 2.4, Math.PI / 2, 2.1, 0xe4dfd2, 0.95, pal);
        this.shelf(0, D - 0.24, W - 0.6, Math.PI, 2.1, 0xe4dfd2, 0.95, pal);
        if (big) for (const x of [-3.2, -0.6]) { this.shelf(x + 0.46, 4.4, 4, Math.PI / 2, 1.6, 0xd8d4c8, 0.95, pal); this.shelf(x, 4.4, 4, -Math.PI / 2, 1.6, 0xd8d4c8, 0.95, pal); }
        this.spots.push({ x: big ? -1.9 : -W / 2 + 1.1, z: big ? 4.4 : D * 0.5, r: 1.3, act: 'browse', label: 'Look at the shelves', a: -Math.PI / 2 });
        if (k === 'grocery') { for (let i = 0; i < 3; i++) { const x = 3.1 + i * 1.05; this.kit.box(x, 0.42, 2.7, 0.95, 0.12, 0.7, 0x8a6a44, 0, 0, -0.25).box(x, 0.2, 2.75, 0.9, 0.4, 0.6, 0x7a5a38); for (let q = 0; q < 14; q++) this.soft.add(new THREE.IcosahedronGeometry(0.06, 1), [0xc0392b, 0x6aa03a, 0xe08a2a][i], new THREE.Matrix4().makeTranslation(x - 0.36 + (q % 5) * 0.18, 0.56 - Math.floor(q / 5) * 0.04, 2.5 + Math.floor(q / 5) * 0.17)); } this.block(4.1, 2.75, 3, 0.7); }
        if (k === 'bikes') for (let i = 0; i < 3; i++) { const x = 1 + i * 1.1; for (const s of [-1, 1]) this.shine.add(new THREE.TorusGeometry(0.33, 0.02, 6, 20), 0x26282c, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x, 0.35, 2.4 + s * 0.52)); this.kit.beam(V(x, 0.35, 1.9), V(x, 0.8, 2.3), 0.04, 0.04, PROD[i]).beam(V(x, 0.8, 2.3), V(x, 0.82, 2.8), 0.04, 0.04, PROD[i]).beam(V(x, 0.3, 2.4), V(x, 0.82, 2.8), 0.04, 0.04, PROD[i]).box(x, 0.92, 2.2, 0.1, 0.05, 0.24, 0x222222); this.block(x, 2.4, 0.3, 1.6); }
        this.sign(this.name, 2.66, D - 0.02, Math.min(W - 1, 5), k === 'pharmacy' ? '#1d7a4c' : k === 'hardware' ? '#b0600e' : '#8a2f28');
        for (const x of big ? [-3, 3] : [0]) for (const z of big ? [3, 8] : [D / 2]) this.lamp(x, z);
        this.guests = [{ x: -1.9, z: 3, a: Math.PI / 2, sit: false }, { x: W * 0.22 - 1.2, z: D - 3.1, a: 0, sit: false }];
        break;
      }
      case 'bakery': case 'cafe': case 'florist': case 'beauty': case 'post': case 'bank': case 'office': case 'doctor': case 'townhall': case 'hotel': case 'garden': {
        const office = ['post', 'bank', 'office', 'doctor', 'townhall', 'hotel'].includes(k), W = k === 'cafe' ? 10 : 8.4, D = k === 'cafe' ? 9 : 7.6;
        this.shell(W, D, k === 'townhall' || k === 'hotel' ? 3.5 : 3, office ? 'stone' : 'wood', office ? 0xd8d0c4 : [0xb98a5a, 0xa8784c, 0xc49a68][this.style % 3], { bakery: 0xf2e2c4, cafe: 0xd8c0a0, florist: 0xe2ebd8, beauty: 0xf0dfe6, post: 0xe6ecd8, bank: 0xe4ebe6, office: 0xe8ecef, doctor: 0xe4eef2, townhall: 0xeee4cc, hotel: 0xecdcc0, garden: 0xe2ebd8 }[k]!, { win: 2.2 });
        const lab = { bakery: 'Order at the counter', cafe: 'Order at the counter', florist: 'Buy flowers', beauty: 'Get a haircut', post: 'Talk to the clerk', bank: 'Talk to the clerk', office: 'Talk to the clerk', doctor: 'See the doctor', townhall: 'Talk to the clerk', hotel: 'Talk to reception', garden: 'Buy plants' }[k]!;
        this.counter(W * 0.16, D - 1.9, k === 'cafe' ? 4 : 3.2, office ? 0x7a6a58 : 0x8a5a3a, office ? 0xe6e0d2 : 0x4a3426, lab, 0.95, k === 'bakery' || k === 'cafe');
        if (k === 'bank') this.spots.push({ x: -W / 2 + 1.0, z: D * 0.5, r: 1.1, act: 'bank', label: 'Use the cash machine', a: -Math.PI / 2 }), this.kit.box(-W / 2 + 0.3, 0.9, D * 0.5, 0.55, 1.8, 0.8, 0x22563c).box(-W / 2 + 0.59, 1.25, D * 0.5, 0.02, 0.35, 0.5, 0x9ad0e0), this.block(-W / 2 + 0.3, D * 0.5, 0.6, 0.8);
        if (k === 'bakery' || k === 'cafe') { this.shelf(W * 0.16, D - 0.24, 4.4, Math.PI, 2, 0x8a6240, 0.8, [0xc08a4a, 0xa86a34, 0xd8a860, 0x8a5230, 0xf0e8d8]); this.sign(k === 'bakery' ? 'Friss kenyér' : 'Kávé, süti, fagylalt', 2.6, D - 0.02, 3.4, '#4a3426'); }
        if (k === 'florist' || k === 'garden') for (let i = 0; i < 9; i++) { const x = -W / 2 + 0.6 + (i % 3) * 0.75, z = 2.3 + Math.floor(i / 3) * 1.15; this.soft.cyl(x, 0, z, 0.15, 0.2, 0.42, 0x5a6a5a, 10); for (let q = 0; q < 8; q++) { const a = q * 0.8, h = 0.6 + r() * 0.35; this.soft.beam(V(x, 0.35, z), V(x + Math.sin(a) * 0.17, h, z + Math.cos(a) * 0.17), 0.012, 0.012, 0x3a7a3a).add(new THREE.IcosahedronGeometry(0.055), [0xd84a5a, 0xf0c040, 0xf4f0f0, 0xb05ac0, 0xe87a30][(i + q) % 5], new THREE.Matrix4().makeTranslation(x + Math.sin(a) * 0.17, h, z + Math.cos(a) * 0.17)); } this.block(x, z, 0.36, 0.36); }
        if (k === 'beauty') for (const z of [2.6, 4.4]) { this.kit.box(-W / 2 + 0.03, 1.5, z, 0.03, 1.2, 0.9, 0xc8dce4).box(-W / 2 + 0.2, 0.85, z, 0.36, 0.05, 1.1, 0xf4f0ec); this.chair(-W / 2 + 1.1, z, -Math.PI / 2, 0x2a2426, 'Sit down'); }
        if (k === 'cafe') { for (const [x, z] of [[-3.4, 2.1], [-3.4, 4.3], [-3.4, 6.6], [0.3, 2.4], [3.2, 2.4]]) this.table(x, z, 0.7, 0.7, 0x7a5236, 2, 0); this.picture(-W / 2, 1.8, 3.2, Math.PI / 2, 1.1, 0.75, 3); this.picture(W / 2, 1.8, 3.6, -Math.PI / 2, 1.1, 0.75, 7); }
        if (office) { this.shelf(-W / 2 + 0.24, D - 2.2, 2.6, Math.PI / 2, 2.1, 0x9a7a58, 0.9, [0x3a4a6a, 0x6a3a34, 0x3a5a44, 0xc8b890]); this.picture(W / 2, 1.7, D * 0.45, -Math.PI / 2, 1.4, 0.9, k === 'townhall' ? 6 : 8); for (const z of [1.9, 2.6, 3.3]) this.chair(W / 2 - 0.45, z, -Math.PI / 2, 0x4a5a6a); }
        if (k === 'doctor') this.kit.box(-W / 2 + 0.6, 0.6, 2.4, 0.75, 0.12, 1.9, 0x8ab0c0).box(-W / 2 + 0.6, 0.27, 2.4, 0.6, 0.54, 1.6, 0xe8ecee), this.block(-W / 2 + 0.6, 2.4, 0.8, 1.9);
        this.plant(W / 2 - 0.4, D - 0.5, 1.4);
        this.plant(-W / 2 + 0.4, 0.8, 1.1);
        this.lamp(-W / 4, D / 2);
        this.lamp(W / 4, D / 2);
        if (k !== 'cafe') this.guests = this.guests.length ? this.guests : [{ x: W * 0.16 - 0.9, z: D - 3, a: 0, sit: false }];
        break;
      }
      case 'restaurant': case 'pub': case 'fastfood': {
        const W = 12, D = 11;
        this.shell(W, D, 3.2, k === 'fastfood' ? 'check' : 'wood', k === 'fastfood' ? 0xe8e0d4 : 0x9a6a44, k === 'pub' ? 0xc8b48a : k === 'fastfood' ? 0xf2e4cc : 0xe8d4b4, { win: 2.8, dado: 0x5a3a26 });
        this.counter(W * 0.2, D - 1.9, 4.6, 0x6a432a, 0x3a261a, 'Order food and drinks', 0.95);
        this.shelf(W * 0.2, D - 0.24, 5, Math.PI, 2.2, 0x5a3a26, 0.85, [0x3a6a3a, 0x8a5a2a, 0xc8b060, 0xa03a2a, 0xe8e0d0]);
        for (const [x, z] of [[-4, 2.2], [-4, 4.9], [-4, 7.6], [0, 2.4], [0, 5.3], [4, 2.4], [4, 5.3]]) this.table(x, z, 1.2, 0.9, 0x7a4e30, 4, k === 'fastfood' ? 0 : [0xb5322b, 0x2f6a44][this.style % 2]);
        for (let i = 0; i < 4; i++) { const x = W * 0.2 - 1.8 + i * 1.1; this.kit.cyl(x, 0, D - 2.65, 0.16, 0.03, 0.05, 0x3a3a3a).cyl(x, 0.03, D - 2.65, 0.025, 0.025, 0.68, 0x8a8a8a, 6).cyl(x, 0.7, D - 2.65, 0.17, 0.17, 0.06, 0x7a2e2a, 12); }
        this.picture(-W / 2, 1.85, 3.5, Math.PI / 2, 1.5, 0.95, 3); this.picture(-W / 2, 1.85, 6.8, Math.PI / 2, 1.5, 0.95, 5); this.picture(W / 2, 1.85, 4, -Math.PI / 2, 1.5, 0.95, 9);
        if (k === 'pub') { this.kit.box(W / 2 - 0.4, 1.0, 8.2, 0.5, 1.9, 1.1, 0x7a2e3a); this.block(W / 2 - 0.4, 8.2, 0.55, 1.1); }
        this.plant(-W / 2 + 0.45, D - 0.5, 1.5);
        for (const x of [-3, 3]) for (const z of [3.4, 7.6]) this.lamp(x, z);
        break;
      }
      case 'clothes': {
        const W = 9, D = 8.5;
        this.shell(W, D, 3.1, 'wood', 0xd0b088, 0xf0ebe2, { win: 2.6 });
        this.counter(W * 0.24, D - 1.7, 2.4, 0x2a2c30, 0xe8e2d6, 'Buy clothes');
        for (const [x, z] of [[-3.2, 2.6], [-3.2, 5], [-0.6, 2.8], [2.4, 2.8]]) { this.shine.beam(V(x - 0.8, 1.45, z), V(x + 0.8, 1.45, z), 0.03, 0.03, 0xb8bcc0).cyl(x - 0.8, 0, z, 0.02, 0.02, 1.45, 0xb8bcc0, 6).cyl(x + 0.8, 0, z, 0.02, 0.02, 1.45, 0xb8bcc0, 6); for (let i = 0; i < 13; i++) this.soft.box(x - 0.7 + i * 0.115, 1.05, z, 0.05, 0.72, 0.42, PROD[Math.floor(r() * PROD.length)], r() * 0.2 - 0.1); this.block(x, z, 1.7, 0.45); this.spots.push({ x, z: z - 0.7, r: 1.0, act: 'wardrobe', label: 'Try on clothes', a: 0, data: 'shop' }); }
        this.kit.box(-W / 2 + 0.03, 1.1, 6.8, 0.04, 2.0, 1.0, 0xc4d8e2);
        this.shelf(0, D - 0.24, W - 1, Math.PI, 2, 0xe8e0d0, 0.8, [0x26282c, 0x7a4a30, 0xe8e4dc, 0x9a3a34, 0x3a4a6a]);
        this.lamp(-2, D / 2); this.lamp(2, D / 2);
        this.guests = [{ x: -3.2, z: 3.7, a: Math.PI, sit: false }];
        break;
      }
      case 'garage': case 'carwash': case 'fuel': case 'cardealer': {
        const shop = k === 'fuel', W = shop ? 8 : 11, D = shop ? 7 : 11;
        this.shell(W, D, shop ? 3 : 4.4, 'concrete', shop ? 0xd0ccc4 : 0x9a9894, k === 'cardealer' ? 0xeef0f0 : 0xd4d6d4, { win: shop ? 2.4 : 3 });
        this.counter(W * 0.24, D - 1.8, 2.6, 0x3a4a5a, 0xc8ccd0, { garage: 'Talk to the mechanic', carwash: 'Order a wash', fuel: 'Pay or buy a snack', cardealer: 'See vehicles for sale' }[k]!);
        this.shelf(W * 0.1, D - 0.24, W * 0.7, Math.PI, 2, 0x6a7078, 0.85, [0x2a2c30, 0xb5322b, 0x3a6a9a, 0xd8b030, 0x8a8e94]);
        if (!shop) {
          const car = new Kit(), cx = -W / 4, cz = 5, col = k === 'cardealer' ? 0x8a2a2a : 0x4a6a8a, y = k === 'garage' ? 1.35 : 0;
          car.box(cx, y + 0.55, cz, 1.75, 0.5, 4.1, col).box(cx, y + 1.02, cz - 0.2, 1.5, 0.46, 2.1, 0x1c2228).box(cx, y + 1.27, cz - 0.2, 1.42, 0.05, 1.8, col).box(cx, y + 0.42, cz + 2.05, 1.7, 0.22, 0.08, 0x22252a).box(cx - 0.6, y + 0.66, cz - 2.06, 0.34, 0.13, 0.03, 0xf4f4e8).box(cx + 0.6, y + 0.66, cz - 2.06, 0.34, 0.13, 0.03, 0xf4f4e8);
          for (const [a, b] of [[-0.8, -1.3], [0.8, -1.3], [-0.8, 1.3], [0.8, 1.3]]) car.add(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 16), 0x1a1a1c, new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(cx + a, y + 0.31, cz + b));
          for (const g of car.parts) this.kit.parts.push(g);
          if (k === 'garage') { this.shine.box(cx - 1.25, 1.2, cz, 0.18, 2.4, 0.3, 0xc83a2a).box(cx + 1.25, 1.2, cz, 0.18, 2.4, 0.3, 0xc83a2a); for (const s of [-1, 1]) this.shine.box(cx + s * 0.75, 1.55, cz - 0.8, 0.9, 0.07, 0.1, 0x8a2a20).box(cx + s * 0.75, 1.55, cz + 0.8, 0.9, 0.07, 0.1, 0x8a2a20); this.block(cx - 1.25, cz, 0.3, 0.4); this.block(cx + 1.25, cz, 0.3, 0.4); this.spots.push({ x: cx + 0.2, z: cz - 2.7, r: 1.4, act: 'lift', label: 'Work on the car', a: 0 }); }
          else this.block(cx, cz, 1.9, 4.3);
          for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) this.kit.add(new THREE.TorusGeometry(0.24, 0.1, 8, 18), 0x1c1c1e, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(W / 2 - 0.45, 0.1 + i * 0.2, 2 + j * 0.8));
          this.block(W / 2 - 0.45, 2.8, 0.7, 2.4);
        } else this.shelf(-W / 2 + 0.24, 3.4, 4, Math.PI / 2, 1.8);
        this.lamp(-W / 4, D * 0.35, undefined, 1.4); this.lamp(W / 4, D * 0.6, undefined, 1.4);
        this.guests = [];
        break;
      }
      case 'gym': {
        this.shell(13, 11, 3.8, 'carpet', 0x5a6068, 0xe4e0d8, { win: 3 });
        this.counter(4, 9.2, 2.6, 0x2a2c30, 0xc84a30, 'Buy a day pass or snacks');
        for (const x of [-5, -3.2, -1.4]) { this.kit.box(x, 0.12, 3, 0.75, 0.2, 1.7, 0x2a2c30).box(x, 0.23, 3.05, 0.55, 0.03, 1.5, 0x101214).box(x, 1.3, 3.8, 0.7, 0.3, 0.08, 0x2a2c30, 0, 0, 0.4); this.shine.box(x - 0.35, 0.75, 3.75, 0.05, 1.2, 0.05, 0xb0b4b8).box(x + 0.35, 0.75, 3.75, 0.05, 1.2, 0.05, 0xb0b4b8); this.block(x, 3.6, 0.7, 0.5); this.spots.push({ x, z: 2.9, r: 0.95, act: 'treadmill', label: 'Run on the treadmill', a: 0, y: 0.24 }); }
        for (const x of [1.5, 4]) { this.kit.box(x, 0.45, 5, 0.32, 0.08, 1.3, 0x8a2a24).box(x, 0.2, 5, 0.1, 0.4, 1, 0x2a2c30); this.shine.beam(V(x - 0.95, 1.05, 5.5), V(x + 0.95, 1.05, 5.5), 0.03, 0.03, 0xc8ccd0).box(x - 0.5, 0.55, 5.55, 0.06, 1.1, 0.06, 0x3a3e44).box(x + 0.5, 0.55, 5.55, 0.06, 1.1, 0.06, 0x3a3e44); for (const s of [-1, 1]) this.kit.add(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 16), 0x1c1c1e, new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x + s * 0.8, 1.05, 5.5)); this.block(x, 5.2, 0.5, 1.4); this.spots.push({ x, z: 3.9, r: 1.0, act: 'train', label: 'Lift weights', a: 0 }); }
        this.kit.box(-6.46, 1.5, 6, 0.04, 2.2, 6, 0xb8ccd4);
        for (let i = 0; i < 6; i++) this.kit.add(new THREE.SphereGeometry(0.09, 8, 6), 0x222428, new THREE.Matrix4().makeTranslation(-5.8, 0.5 + (i % 2) * 0.4, 6 + i * 0.4));
        for (const x of [-3.5, 3.5]) for (const z of [3, 8]) this.lamp(x, z);
        this.guests = [{ x: -4, z: 7, a: 2, sit: false }, { x: -1.5, z: 7.6, a: 3, sit: false }];
        break;
      }
      case 'library': case 'school': {
        this.shell(12, 11, 3.4, 'wood', 0xb08a5c, 0xeae2cc, { win: 2.8 });
        this.counter(3.6, 9.2, 2.8, 0x7a5a3a, 0xc8a878, k === 'library' ? 'Talk to the librarian' : 'Talk to the teacher');
        const books = [0x6a3a34, 0x3a4a6a, 0x3a5a44, 0xc8a860, 0x8a4a3a, 0x4a3a5a, 0xd8ceb0];
        this.shelf(-2, 10.76, 7, Math.PI, 2.5, 0x7a5638, 1, books); this.shelf(-5.76, 6, 7, Math.PI / 2, 2.5, 0x7a5638, 1, books);
        if (k === 'library') { this.shelf(-2.15, 7, 3, Math.PI / 2, 1.9, 0x7a5638, 1, books); this.shelf(-2.6, 7, 3, -Math.PI / 2, 1.9, 0x7a5638, 1, books); }
        this.spots.push({ x: -4.6, z: 6, r: 1.4, act: 'read', label: 'Read about local history', a: -Math.PI / 2 });
        for (const [x, z] of [[-3, 2.6], [0.6, 2.8], [3.8, 2.8], [2.6, 5.8]]) this.table(x, z, 1.4, 0.8, 0xa87c50, 4, 0);
        this.picture(5.98, 1.8, 6.2, -Math.PI / 2, 2, 1.2, 3);
        for (const x of [-3, 3]) for (const z of [3, 7.6]) this.lamp(x, z);
        break;
      }
      case 'culture': {
        this.shell(16, 16, 5.2, 'wood', 0xa8784c, 0xe0d2b8, { win: 3.4 });
        this.counter(-5.2, 2.8, 2.6, 0x6a4a34, 0xd8c8a8, 'Tickets and events');
        this.clerk = { x: -5.2, z: 3.8, a: Math.PI };
        this.kit.box(0, 0.4, 13.6, 12, 0.8, 4.4, 0x6a4a30).box(0, 0.4, 11.3, 2, 0.4, 0.5, 0x5a3a26);
        this.block(0, 13.6, 12, 4.4);
        for (const s of [-1, 1]) for (let i = 0; i < 6; i++) this.soft.box(s * (6.1 - i * 0.28), 2.9, 12.2 + (i % 2) * 0.12, 0.3, 4.4, 0.16, 0x7a1f24);
        this.soft.box(0, 4.75, 12.1, 13, 0.7, 0.2, 0x7a1f24);
        this.kit.box(3.6, 1.35, 14, 1.5, 0.95, 0.65, 0x17171a).box(3.6, 1.5, 13.6, 1.3, 0.06, 0.24, 0xf4f2ea);
        this.spots.push({ x: 0, z: 10.8, r: 1.8, act: 'stage', label: 'Perform on stage', a: 0 });
        for (let j = 0; j < 3; j++) for (const x of [-3.4, -2.6, -1.8, 1.8, 2.6, 3.4]) this.chair(x, 5.4 + j * 1.35, 0, 0x7a2e2a);
        [3, 6, 9].forEach((q, i) => { this.picture(7.98, 2.1, 3 + i * 2.6, -Math.PI / 2, 1.7, 1.15, q); this.spots.push({ x: 7, z: 3 + i * 2.6, r: 1.1, act: 'exhibit', label: 'Look at the picture', a: Math.PI / 2, data: i }); });
        for (const x of [-4, 4]) for (const z of [4, 10]) this.lamp(x, z, 5.2, 1.6);
        break;
      }
      case 'church': {
        this.shell(11, 20, 7.5, 'stone', 0xd8cdb8, 0xf4eee0, { win: 0, ceil: 0xf0e6d0 });
        for (let j = 0; j < 7; j++) for (const s of [-1, 1]) { const z = 3.6 + j * 1.55, x = s * 2.9; this.kit.box(x, 0.45, z, 3.4, 0.06, 0.42, 0x6a4428).box(x, 0.75, z - 0.22, 3.4, 0.66, 0.05, 0x5a3820).box(x - 1.68, 0.5, z, 0.06, 1, 0.5, 0x5a3820).box(x + 1.68, 0.5, z, 0.06, 1, 0.5, 0x5a3820); this.block(x, z - 0.2, 3.4, 0.12); for (const o of [-1, 0, 1]) { this.spots.push({ x: x + o, z, r: 0.8, act: 'seat', label: 'Sit in the pew', a: 0, y: 0.47 }); if ((j + o) % 3 === 0) this.guests.push({ x: x + o, z, a: 0, sit: true }); } }
        this.soft.box(0, 0.01, 9, 1.5, 0.015, 15, 0x7a1f24);
        this.kit.box(0, 0.12, 17.6, 8, 0.24, 4.6, 0xc8bca4).box(0, 0.75, 17.9, 2.4, 1.05, 0.9, 0xe8e0d0).box(0, 1.3, 17.9, 2.7, 0.08, 1.05, 0xf4efe4);
        this.block(0, 17.9, 2.7, 1.05);
        this.shine.box(0, 2.0, 18.0, 0.07, 1.1, 0.07, 0xd0a040).box(0, 2.25, 18.0, 0.55, 0.07, 0.07, 0xd0a040);
        for (const s of [-1, 1]) { this.soft.cyl(s * 0.95, 1.34, 17.9, 0.03, 0.03, 0.32, 0xf4f0e0, 8); for (let q = 0; q < 4; q++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.4), this.windows); m.position.set(s * 5.47, 3.9, 4 + q * 3.7); m.rotation.y = (-s * Math.PI) / 2; this.group.add(m); this.kit.box(s * 5.45, 3.9, 4 + q * 3.7, 0.05, 3.5, 0.06, 0x5a4a3a).box(s * 5.45, 3.9, 4 + q * 3.7, 0.05, 0.06, 1.1, 0x5a4a3a); } }
        this.kit.box(-4.4, 0.8, 15, 0.9, 0.06, 0.5, 0x3a3230).box(-4.4, 0.4, 15, 0.08, 0.8, 0.08, 0x3a3230);
        for (let i = 0; i < 6; i++) this.soft.cyl(-4.75 + i * 0.14, 0.83, 15, 0.025, 0.025, 0.1 + (i % 3) * 0.04, 0xf4efe0, 6);
        this.spots.push({ x: -4.4, z: 14.2, r: 1.1, act: 'candle', label: 'Light a candle', a: 0, sub: '200 Ft' }, { x: 0, z: 15, r: 1.2, act: 'altar', label: 'Have a quiet moment', a: 0 });
        this.clerk = { x: 2.4, z: 15.8, a: Math.PI };
        for (const z of [5, 11, 16]) this.lamp(0, z, 7.5, 2.2);
        break;
      }
      case 'stable': {
        this.shell(11, 12, 4, 'concrete', 0xc0a888, 0xb08a5c, { win: 2, ceil: 0x8a6a44 });
        this.counter(3.8, 10.2, 2, 0x6a4a30, 0x8a6a44, 'Talk to the instructor');
        for (let i = 0; i < 3; i++) { const z = 2.6 + i * 3.1; this.kit.box(-2.6, 0.7, z, 0.1, 1.4, 2.8, 0x7a5232).box(-4, 0.9, z + 1.5, 2.9, 1.8, 0.08, 0x6a4628); this.block(-4, z, 2.9, 2.9); this.spots.push({ x: -1.9, z, r: 1.3, act: 'horse', label: 'Pat the horse', a: -Math.PI / 2, data: i }); this.soft.box(-4, 0.06, z, 2.6, 0.12, 2.6, 0xd0b060); }
        for (let i = 0; i < 4; i++) this.soft.box(4.6, 0.3 + (i % 2) * 0.55, 2.5 + Math.floor(i / 2) * 1.2, 0.9, 0.5, 1.1, 0xc8a850);
        this.block(4.6, 3.1, 1, 2.4);
        this.lamp(0, 3.5); this.lamp(0, 8.5);
        this.guests = [];
        break;
      }
      case 'flat': case 'home': case 'villa': {
        const v = k === 'villa', f = k === 'flat', W = v ? 13 : f ? 7.4 : 9.6, D = v ? 11 : f ? 7 : 8.6, wall = [0xf0e4cc, 0xdfe6dc, 0xf2dcc8, 0xdde4ea, 0xece4d4][this.style % 5], ac = [0x6a7a8a, 0x8a4a3a, 0x4a6a4a, 0x7a5a7a, 0x3a5a7a][this.style % 5];
        this.shell(W, D, v ? 3.2 : 2.75, 'wood', [0xb98a5a, 0x9a6a44, 0xc8a070][this.style % 3], wall, { win: v ? 2.6 : 1.6 });
        this.rug(-W / 4, 2.7, W * 0.32, 2.1, ac, 0xe8dcc4);
        this.sofa(-W / 4, 3.75, Math.PI, ac, v ? 2.6 : 1.9);
        this.tv(-W / 4, 1.0, 0);
        this.kitchen(W / 2 - 0.35, D * 0.42, v ? 3.6 : 2.3, -Math.PI / 2, [0xe8e2d4, 0x9ab0a4, 0xd8c8a8, 0x8a9ab0][this.style % 4]);
        this.table(W * 0.16, D * (f ? 0.32 : 0.4), v ? 1.6 : 0.95, 0.85, 0x9a6a42, v ? 4 : 2, 0);
        this.bed(-W / 2 + (v ? 1.2 : 1.0), D - 1.25, Math.PI, v ? 1.7 : 1.4, ac);
        this.wardrobe(f ? 0.5 : -W / 2 + (v ? 3.4 : 2.7), D - 0.33, Math.PI);
        // bathroom corner
        this.kit.box(W / 2 - 2.2, 1.1, D - 1.2, 0.08, 2.2, 2.4, wall).box(W / 2 - 0.62, 0.06, D - 0.62, 1.2, 0.12, 1.2, 0xf4f6f8).box(W / 2 - 1.65, 0.42, D - 0.3, 0.42, 0.45, 0.55, 0xf6f8fa).box(W / 2 - 1.25, 1.1, D - 1.23, 0.02, 2.0, 1.2, 0xcfe0e6);
        this.shine.beam(V(W / 2 - 0.2, 0.9, D - 0.1), V(W / 2 - 0.2, 2.1, D - 0.1), 0.03, 0.03, 0xc8ccd0).box(W / 2 - 0.35, 2.1, D - 0.25, 0.3, 0.03, 0.3, 0xc8ccd0);
        this.block(W / 2 - 2.2, D - 1.2, 0.12, 2.4);
        this.spots.push({ x: W / 2 - 0.65, z: D - 0.75, r: 0.85, act: 'shower', label: 'Take a shower', a: 0 });
        this.shelf(-W / 2 + 0.22, D * 0.5, 1.2, Math.PI / 2, 1.8, 0x8a6240, 0.85, [0x6a3a34, 0x3a4a6a, 0x3a5a44, 0xc8a860, 0xd8ceb0]);
        this.spots.push({ x: -W / 2 + 0.95, z: D * 0.5, r: 0.8, act: 'read', label: 'Read a book', a: -Math.PI / 2 });
        this.picture(-W / 4, 1.75, D, Math.PI, 1.2, 0.8, 3 + this.style * 3); this.picture(-W / 2, 1.7, 2.2, Math.PI / 2, 0.8, 0.6, this.style + 5);
        this.plant(W / 2 - 0.45, 0.7, 1.3);
        if (v) { this.kit.box(1.4, 0.95, D - 0.45, 1.5, 1.2, 0.6, 0x17171a).box(1.4, 0.82, D - 0.86, 1.36, 0.05, 0.22, 0xf4f2ea).box(1.4, 0.24, D - 1.35, 0.7, 0.48, 0.35, 0x26201c); this.block(1.4, D - 0.6, 1.5, 0.8); this.spots.push({ x: 1.4, z: D - 1.5, r: 1.1, act: 'piano', label: 'Play the piano', a: 0 }); }
        this.lamp(-W / 4, D * 0.35); this.lamp(W / 4, D * 0.4); this.lamp(-W / 4, D - 1.6); if (!f) this.lamp(W / 2 - 1, D - 1);
        this.guests = this.guests.slice(0, 2);
        this.clerk = { x: W * 0.02, z: D * 0.62, a: Math.PI };
        break;
      }
    }
  }
  resolve(p: { x: number; z: number }, r: number) {
    const b = this.bounds;
    p.x = clamp(p.x, b.minX + r + 0.04, b.maxX - r - 0.04);
    p.z = clamp(p.z, b.minZ + r + 0.1, b.maxZ - r - 0.04);
    for (let k = 0; k < 2; k++) for (const q of this.boxes) {
      const cx = clamp(p.x, q.x0, q.x1), cz = clamp(p.z, q.z0, q.z1), dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d > 1e-4) (p.x = cx + (dx / d) * r), (p.z = cz + (dz / d) * r);
      else { const e = [p.x - q.x0, q.x1 - p.x, p.z - q.z0, q.z1 - p.z], i = e.indexOf(Math.min(...e)); if (i === 0) p.x = q.x0 - r; else if (i === 1) p.x = q.x1 + r; else if (i === 2) p.z = q.z0 - r; else p.z = q.z1 + r; }
    }
  }
  light(sky: THREE.Color, day: number) {
    this.windows.color.copy(sky).lerp(new THREE.Color(1, 1, 1), 0.35 * day).multiplyScalar(0.12 + day * 1.1);
    this.sun.intensity = 0.25 + day * 1.7;
    this.hemi.intensity = 0.75 + day * 0.75;
    for (const l of this.lamps) l.intensity = 5 + (1 - day) * 7;
  }
  dispose() {
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const q = m.material as THREE.MeshStandardMaterial; if (q.map && ![...tex.values()].includes(q.map)) q.map.dispose(); q.dispose(); } });
    this.sun.shadow.map?.dispose();
  }
}
