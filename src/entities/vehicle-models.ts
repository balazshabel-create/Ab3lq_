import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp } from '../core/math';

export type VKind = 'hatch' | 'sedan' | 'suv' | 'van' | 'sports' | 'retro' | 'pickup' | 'taxi' | 'bus' | 'moto' | 'scooter' | 'bicycle' | 'mtb';
export interface VSpec {
  kind: VKind; name: string; cls: 'car' | 'bike' | 'bus'; price: number;
  L: number; W: number; H: number; wb: number; r: number;
  /** m/s², m/s, grip (lateral g), steering angle rad */ acc: number; top: number; grip: number; steer: number; brake: number;
  /** litres / 100 km; 0 = human powered */ fuel: number; tank: number; seats: number; mass: number; desc: string;
}
export const SPECS: Record<VKind, VSpec> = {
  hatch: { kind: 'hatch', name: 'Kövi Compact 1.2', cls: 'car', price: 2_400_000, L: 3.95, W: 1.72, H: 1.49, wb: 2.5, r: 0.31, acc: 5.6, top: 46, grip: 1.0, steer: 0.62, brake: 11, fuel: 5.6, tank: 42, seats: 5, mass: 1050, desc: 'Fordulékony, takarékos kisautó.' },
  sedan: { kind: 'sedan', name: 'Benta 2.0', cls: 'car', price: 5_200_000, L: 4.65, W: 1.82, H: 1.45, wb: 2.78, r: 0.33, acc: 6.6, top: 57, grip: 1.08, steer: 0.58, brake: 12, fuel: 6.8, tank: 58, seats: 5, mass: 1420, desc: 'Kényelmes családi limuzin.' },
  suv: { kind: 'suv', name: 'Nyakas 4x4', cls: 'car', price: 9_800_000, L: 4.55, W: 1.9, H: 1.72, wb: 2.7, r: 0.38, acc: 6.0, top: 52, grip: 1.0, steer: 0.56, brake: 11.5, fuel: 8.9, tank: 62, seats: 5, mass: 1750, desc: 'Összkerékhajtás: földúton is megállja a helyét.' },
  van: { kind: 'van', name: 'Füzes Cargo', cls: 'car', price: 6_400_000, L: 5.2, W: 2.0, H: 2.25, wb: 3.2, r: 0.35, acc: 4.6, top: 42, grip: 0.88, steer: 0.56, brake: 10, fuel: 9.4, tank: 75, seats: 3, mass: 2100, desc: 'Tágas furgon kiszállításhoz.' },
  sports: { kind: 'sports', name: 'Iharos GT', cls: 'car', price: 24_500_000, L: 4.4, W: 1.92, H: 1.24, wb: 2.55, r: 0.34, acc: 9.6, top: 74, grip: 1.35, steer: 0.55, brake: 15, fuel: 12.5, tank: 60, seats: 2, mass: 1350, desc: 'Versenypályára való sportkupé.' },
  retro: { kind: 'retro', name: 'Szarvas 601', cls: 'car', price: 690_000, L: 3.5, W: 1.5, H: 1.43, wb: 2.02, r: 0.29, acc: 3.6, top: 30, grip: 0.85, steer: 0.6, brake: 8, fuel: 7.2, tank: 24, seats: 4, mass: 640, desc: 'Igazi retró klasszikus kéthengeres motorral.' },
  pickup: { kind: 'pickup', name: 'Iharos Pickup', cls: 'car', price: 7_900_000, L: 5.1, W: 1.88, H: 1.76, wb: 3.1, r: 0.39, acc: 5.6, top: 45, grip: 0.95, steer: 0.54, brake: 10.5, fuel: 9.8, tank: 76, seats: 5, mass: 1950, desc: 'Strapabíró platós terepjáró.' },
  taxi: { kind: 'taxi', name: 'Benta Taxi', cls: 'car', price: 0, L: 4.65, W: 1.82, H: 1.45, wb: 2.78, r: 0.33, acc: 6.6, top: 53, grip: 1.08, steer: 0.58, brake: 12, fuel: 6.4, tank: 58, seats: 5, mass: 1450, desc: 'Céges taxi.' },
  bus: { kind: 'bus', name: 'Helyi járat', cls: 'bus', price: 0, L: 9.6, W: 2.5, H: 3.0, wb: 5.2, r: 0.46, acc: 3.4, top: 28, grip: 0.7, steer: 0.62, brake: 7, fuel: 24, tank: 180, seats: 40, mass: 9000, desc: 'Midibusz.' },
  moto: { kind: 'moto', name: 'Viadukt 650', cls: 'bike', price: 2_900_000, L: 2.1, W: 0.8, H: 1.2, wb: 1.42, r: 0.32, acc: 8.8, top: 58, grip: 1.15, steer: 0.5, brake: 12, fuel: 4.4, tank: 15, seats: 2, mass: 200, desc: 'Naked motor kanyargós utakra.' },
  scooter: { kind: 'scooter', name: 'Csiga 50', cls: 'bike', price: 480_000, L: 1.8, W: 0.7, H: 1.12, wb: 1.26, r: 0.23, acc: 3.2, top: 14.5, grip: 0.9, steer: 0.6, brake: 8, fuel: 2.4, tank: 5.5, seats: 2, mass: 95, desc: 'Városi robogó, jogosítvány nélkül is.' },
  bicycle: { kind: 'bicycle', name: 'Trekking kerékpár', cls: 'bike', price: 120_000, L: 1.75, W: 0.6, H: 1.1, wb: 1.08, r: 0.35, acc: 2.6, top: 9.2, grip: 0.9, steer: 0.65, brake: 6, fuel: 0, tank: 0, seats: 1, mass: 15, desc: 'Megbízható városi bringa.' },
  mtb: { kind: 'mtb', name: 'Kő-hegy MTB', cls: 'bike', price: 340_000, L: 1.78, W: 0.7, H: 1.08, wb: 1.14, r: 0.36, acc: 2.7, top: 11, grip: 1.05, steer: 0.62, brake: 7.5, fuel: 0, tank: 0, seats: 1, mass: 13, desc: 'Teleszkópos hegyikerékpár az erdei ösvényekre.' },
};
export const PAINTS = [0xc9ccd0, 0xf0f0ee, 0x1c1e22, 0x5b6168, 0x7c1d22, 0x23406e, 0x2f5a48, 0x8a7a5c, 0xb8442c, 0x35606e, 0xd0b23a, 0x4a3a5a, 0x9fb4c4];

/** part ids understood by the vehicle shader */
const P = { fix: 0, paint: 1, glass: 2, head: 3, brake: 4, rev: 5, indL: 6, indR: 7, chrome: 8, sign: 9 };

class VKit {
  parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, part = P.fix, w = 0, px = 0, py = 0, pz = 0, crease = 0.6) {
    g = toCreasedNormals(g.index ? g.toNonIndexed() : g, crease);
    const n = g.attributes.position.count, c = new Float32Array(n * 3), a = new Float32Array(n), b = new Float32Array(n * 4), q = new THREE.Color(color);
    for (let i = 0; i < n; i++) c.set([q.r, q.g, q.b], i * 3), (a[i] = part), b.set([px, py, pz, w], i * 4);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('aPart', new THREE.BufferAttribute(a, 1));
    g.setAttribute('aW', new THREE.BufferAttribute(b, 4));
    this.parts.push(g);
    return this;
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, part = P.fix, rx = 0, ry = 0, rz = 0, w = 0, px = 0, py = 0, pz = 0) {
    return this.add(new THREE.BoxGeometry(sx, sy, sz).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)), color, part, w, px, py, pz);
  }
  bar(a: number[], b: number[], r: number, color: number, part = P.fix, w = 0, pv: number[] = [0, 0, 0], seg = 7) {
    const A = new THREE.Vector3(...(a as [number, number, number])), B = new THREE.Vector3(...(b as [number, number, number])), l = A.distanceTo(B);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    return this.add(new THREE.CylinderGeometry(r, r, l, seg).applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1))), color, part, w, pv[0], pv[1], pv[2], 1.2);
  }
  quad(q: number[][], color: number, part = P.fix, w = 0, pv = [0, 0, 0]) {
    const g = new THREE.BufferGeometry(), v: number[] = [];
    for (const i of [0, 1, 2, 0, 2, 3]) v.push(...q[i]);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
    return this.add(g, color, part, w, pv[0], pv[1], pv[2]);
  }
  /** mirrored loft; every station has the same number of [x, y] points from the bottom centre to the top centre */
  loft(st: { z: number; p: [number, number][] }[], color: number, part: number, crease = 0.55) {
    const v: number[] = [], push = (a: number[], b: number[], c: number[], d: number[]) => v.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < st[i].p.length - 1; j++) {
      const A = st[i], B = st[i + 1], a = A.p[j], b = A.p[j + 1], c = B.p[j + 1], d = B.p[j];
      push([a[0], a[1], A.z], [d[0], d[1], B.z], [c[0], c[1], B.z], [b[0], b[1], A.z]);
      push([-a[0], a[1], A.z], [-b[0], b[1], A.z], [-c[0], c[1], B.z], [-d[0], d[1], B.z]);
    }
    for (const [s, sg] of [[st[0], 1], [st[st.length - 1], -1]] as [typeof st[0], number][]) for (let j = 0; j < s.p.length - 1; j++) {
      const a = s.p[j], b = s.p[j + 1], q = [[-a[0], a[1], s.z], [a[0], a[1], s.z], [b[0], b[1], s.z], [-b[0], b[1], s.z]];
      if (sg > 0) push(q[0], q[1], q[2], q[3]); else push(q[1], q[0], q[3], q[2]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
    return this.add(g, color, part, 0, 0, 0, 0, crease);
  }
  wheel(x: number, y: number, z: number, r: number, w: number, idx: number, rim = 0xb9bec4, thin = false) {
    const rot = new THREE.Matrix4().makeRotationZ(Math.PI / 2), at = (g: THREE.BufferGeometry, c: number, part = P.fix, cr = 0.6) => this.add(g.applyMatrix4(rot).translate(x, y, z), c, part, idx, x, y, z, cr);
    if (thin) {
      this.add(new THREE.TorusGeometry(r - w / 2, w / 2, 6, 22).rotateY(Math.PI / 2).translate(x, y, z), 0x1a1a1c, P.fix, idx, x, y, z, 1.5);
      this.add(new THREE.TorusGeometry(r - w * 1.2, w * 0.28, 4, 22).rotateY(Math.PI / 2).translate(x, y, z), rim, P.chrome, idx, x, y, z, 1.5);
      for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.2832; this.bar([x, y, z], [x, y + Math.cos(a) * (r - w), z + Math.sin(a) * (r - w)], 0.005, 0xb0b5ba, P.fix, idx, [x, y, z], 3); }
      at(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 8), 0x55595e);
      return this;
    }
    at(new THREE.CylinderGeometry(r, r, w, 20), 0x18181a);
    at(new THREE.CylinderGeometry(r * 0.66, r * 0.66, w + 0.012, 16), 0x3a3d42);
    const o = Math.sign(x) || 1;
    for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.2832; this.box(x + o * (w / 2 + 0.006), y + Math.cos(a) * r * 0.36, z + Math.sin(a) * r * 0.36, 0.02, r * 0.6, r * 0.2, rim, P.chrome, a, 0, 0, idx, x, y, z); }
    at(new THREE.CylinderGeometry(r * 0.17, r * 0.17, w + 0.04, 10), rim, P.chrome);
    return this;
  }
  geo() {
    const g = mergeGeometries(this.parts)!;
    g.computeBoundingSphere();
    return g;
  }
}

function car(s: VSpec, o: { nose: number; hood: number; belt: number; tail: number; cab: [number, number, number, number]; clear?: number; top?: number; doors?: number; box?: boolean; bed?: boolean; round?: number; taxi?: boolean }): THREE.BufferGeometry {
  const k = new VKit(), W = s.W / 2, L = s.L / 2, yb = o.clear ?? 0.19, [c0, c1, c2, c3] = o.cab, H = s.H, rn = o.round ?? 1;
  const sec = (w: number, y0: number, top: number): [number, number][] => [[0, y0], [w * 0.86, y0], [w * 0.975, y0 + 0.09], [w, lerp(y0, top, 0.52)], [w * 0.985, top - 0.09 * rn], [w * 0.9, top - 0.012], [w * 0.5, top + 0.012], [0, top + 0.02]];
  const topAt = (z: number) => (z > c0 ? lerp(o.hood, o.nose, Math.pow(clamp((z - c0) / (L - 0.1 - c0), 0, 1), 1.4)) : z > c3 ? o.belt : lerp(o.tail, o.belt, clamp((z + L) / (c3 + L), 0, 1)));
  const st = [
    { z: L, p: sec(W * 0.76, yb + 0.1, o.nose - 0.14) }, { z: L - 0.07, p: sec(W * 0.88, yb + 0.03, o.nose - 0.05) }, { z: L - 0.24, p: sec(W * 0.965, yb, topAt(L - 0.24)) }, { z: L - 0.7, p: sec(W, yb, topAt(L - 0.7)) },
    { z: c0, p: sec(W, yb, o.hood) }, { z: c0 - 0.12, p: sec(W, yb, o.belt) }, { z: (c0 + c3) / 2, p: sec(W * 1.005, yb, o.belt) }, { z: Math.max(c3, -L + 0.3), p: sec(W, yb, o.belt) },
    { z: -L + 0.22, p: sec(W * 0.975, yb, o.tail) }, { z: -L + 0.06, p: sec(W * 0.92, yb + 0.03, o.tail - 0.03) }, { z: -L, p: sec(W * 0.84, yb + 0.1, o.tail - 0.12) },
  ];
  k.loft(st, 0xffffff, P.paint);
  // greenhouse: painted frame, glass laid on top
  const wb = W * 0.925, wt = W * (o.box ? 0.86 : 0.74), yB = o.belt - 0.02, yT = H - 0.05;
  const B = (z: number): [number, number][] => { // half outline at z of the cabin
    const t = z > c1 ? (c0 - z) / (c0 - c1) : z < c2 ? (z - c3) / (c2 - c3) : 1, y = lerp(yB, yT, clamp(t, 0, 1)), q = clamp(t, 0, 1);
    return [[0, yB - 0.1], [wb, yB - 0.1], [wb, yB], [lerp(wb, wt, q), y], [lerp(wb, wt, q) * 0.86, y + 0.035 * q], [0, y + 0.055 * q]];
  };
  k.loft([{ z: c0, p: B(c0) }, { z: lerp(c0, c1, 0.5), p: B(lerp(c0, c1, 0.5)) }, { z: c1, p: B(c1) }, { z: (c1 + c2) / 2, p: B((c1 + c2) / 2) }, { z: c2, p: B(c2) }, { z: lerp(c2, c3, 0.5), p: B(lerp(c2, c3, 0.5)) }, { z: c3, p: B(c3) }], 0xffffff, P.paint, 0.7);
  const G = 0x10161b, e = 0.012;
  const slope = (za: number, zb: number, m0: number, m1: number, sg: number) => { // windscreens
    const f = (t: number, x: number): number[] => [x * lerp(wb, wt, t) * 0.9, lerp(yB, yT, t) + 0.055 * t + e * 1.6, lerp(za, zb, t) + sg * e * 1.6];
    const q = [f(m0, 1), f(m0, -1), f(m1, -1), f(m1, 1)];
    k.quad(sg > 0 ? [q[1], q[0], q[3], q[2]] : q, G, P.glass);
  };
  slope(c0, c1, 0.08, 0.93, 1);
  if (!o.box) slope(c3, c2, o.bed ? 0.1 : 0.12, 0.9, -1);
  // side windows between the pillars
  const xAt = (t: number) => lerp(wb, wt, t) + e, zF = (t: number) => lerp(c0, c1, t), zR = (t: number) => lerp(c3, c2, t), t0 = 0.12, t1 = 0.86, yy = (t: number) => lerp(yB, yT, t);
  const nd = o.doors ?? 4, mid = nd === 2 ? lerp(c1, c2, 0.72) : lerp(c1, c2, 0.46), pil = 0.045;
  for (const sd of [1, -1]) {
    const side = (za0: number, za1: number, zb0: number, zb1: number) => { const q = [[sd * xAt(t0), yy(t0), za0], [sd * xAt(t0), yy(t0), zb0], [sd * xAt(t1), yy(t1), zb1], [sd * xAt(t1), yy(t1), za1]]; k.quad(sd > 0 ? q : [q[1], q[0], q[3], q[2]], G, P.glass); };
    side(zF(t0) - 0.1, zF(t1) - 0.06, mid + pil, mid + pil);
    if (!o.box) side(mid - pil, mid - pil, zR(t0) + (o.bed ? 0.08 : 0.14), zR(t1) + 0.08);
    else k.box(sd * (W * 0.985 + 0.004), (yb + H) / 2, (mid - L) / 2, 0.012, 0.03, 0.02, 0x222222);
  }
  // sill, bumpers, grille, plates, handles, seams
  for (const sd of [1, -1]) {
    k.box(sd * W * 0.985, yb + 0.05, 0, 0.05, 0.1, s.wb - s.r * 2.5, 0x26282b);
    k.box(sd * (W + 0.07), o.belt + 0.05, c0 - 0.22, 0.17, 0.12, 0.09, 0xffffff, P.paint);
    for (const z of [mid, ...(nd === 4 ? [lerp(mid, c3, 0.8)] : [])]) k.box(sd * W * 0.998, lerp(yb, o.belt, 0.55), z, 0.012, (o.belt - yb) * 0.78, 0.012, 0x15171a);
    k.box(sd * W * 1.0, o.belt - 0.13, mid + 0.16, 0.03, 0.035, 0.16, 0x2a2c30);
    if (nd === 4) k.box(sd * W * 1.0, o.belt - 0.13, lerp(mid, c3, 0.72) + 0.02, 0.03, 0.035, 0.16, 0x2a2c30);
  }
  const fz = L - 0.02, nY = o.nose - 0.1;
  k.box(0, yb + 0.16, fz, W * 1.25, 0.16, 0.05, 0x1d1f22).box(0, nY - 0.05, fz - 0.005, W * 0.8, 0.13, 0.04, 0x15171a).box(0, nY + 0.02, fz + 0.012, 0.13, 0.1, 0.03, 0xc8ccd0, P.chrome);
  k.box(0, yb + 0.2, fz + 0.03, 0.5, 0.11, 0.015, 0xf2f2f0).box(-0.23, yb + 0.2, fz + 0.034, 0.045, 0.11, 0.015, 0x2348a0);
  k.box(0, yb + 0.14, -L + 0.02, W * 1.35, 0.16, 0.05, 0x1d1f22).box(0, lerp(yb, o.tail, 0.62), -L - 0.004, 0.5, 0.11, 0.015, 0xf2f2f0);
  if (s.kind === 'retro') for (const sd of [1, -1]) {
    k.add(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 16).rotateX(Math.PI / 2).translate(sd * W * 0.72, nY - 0.02, L - 0.02), 0xf6f4e6, P.head);
    k.box(sd * W * 0.82, o.tail - 0.25, -L + 0.02, 0.12, 0.26, 0.05, 0x8a1a16, P.brake).box(sd * W * 0.82, yb + 0.28, L - 0.05, 0.12, 0.08, 0.05, 0xd8882a, sd > 0 ? P.indL : P.indR);
  } else for (const sd of [1, -1]) {
    k.box(sd * W * 0.7, nY, L - 0.055, 0.4, 0.12, 0.09, 0xf2f4f6, P.head, 0, sd * 0.32);
    k.box(sd * W * 0.88, nY - 0.005, L - 0.14, 0.09, 0.1, 0.1, 0xd8882a, sd > 0 ? P.indL : P.indR, 0, sd * 0.5);
    if (o.box) k.box(sd * W * 0.9, 1.05, -L + 0.01, 0.12, 0.5, 0.06, 0x8a1a16, P.brake).box(sd * W * 0.9, 0.72, -L + 0.01, 0.12, 0.13, 0.06, 0xd8882a, sd > 0 ? P.indL : P.indR);
    else k.box(sd * W * 0.7, o.tail - 0.14, -L + 0.035, 0.42, 0.13, 0.08, 0x8a1a16, P.brake, 0, -sd * 0.25).box(sd * W * 0.52, o.tail - 0.25, -L + 0.02, 0.13, 0.05, 0.05, 0xe8e8e8, P.rev).box(sd * W * 0.86, o.tail - 0.25, -L + 0.06, 0.12, 0.05, 0.08, 0xd8882a, sd > 0 ? P.indL : P.indR);
  }
  // wheels and arches
  let i = 1;
  for (const z of [s.wb / 2, -s.wb / 2]) for (const sd of [1, -1]) {
    const pts: number[][] = [], R = s.r * 1.17, a0 = Math.asin(clamp((yb - s.r) / R, -1, 1));
    for (let j = 0; j <= 14; j++) { const a = a0 + ((Math.PI - 2 * a0) * j) / 14; pts.push([sd * (W * 1.004 + 0.004), s.r + Math.sin(a) * R, z + Math.cos(a) * R * 1.03]); }
    for (let j = 0; j < 14; j++) { const q = [[sd * (W * 1.004 + 0.004), yb, z], pts[j], pts[j + 1], pts[j + 1]]; k.quad(sd > 0 ? [q[0], q[2], q[1], q[1]] : q, 0x0c0d0e); }
    k.wheel(sd * (W - 0.095), s.r, z, s.r, 0.225, i++, s.kind === 'retro' ? 0xd8d2c0 : 0xb9bec4);
  }
  // front left door (driver) - hinged on its leading edge
  {
    const z0 = Math.min(c0 - 0.16, s.wb / 2 - s.r * 1.25), z1 = mid + 0.015, x = W * 1.004, y0 = yb + 0.13, y1 = o.belt - 0.05, pv = [x, 0, z0];
    k.quad([[x + 0.003, y0, z0], [x + 0.003, y0, z1], [x + 0.003, y1, z1], [x + 0.003, y1, z0]], 0x0b0c0d);
    k.box(x + 0.012, (y0 + y1) / 2, (z0 + z1) / 2, 0.02, y1 - y0, z0 - z1, 0xffffff, P.paint, 0, 0, 0, 5, ...(pv as [number, number, number]));
    k.box(x + 0.03, y1 - 0.09, z1 + 0.12, 0.03, 0.035, 0.15, 0x2a2c30, P.fix, 0, 0, 0, 5, ...(pv as [number, number, number]));
  }
  if (o.box) { // van body: rear box panels already painted by the cabin loft; add rear doors
    k.box(0, (yb + H) / 2 + 0.08, c3 - 0.0, 0.014, H * 0.62, 0.02, 0x1b1d20);
    for (const sd of [1, -1]) k.box(sd * W * 0.42, H * 0.72, c3 - 0.012, W * 0.6, 0.42, 0.01, G, P.glass);
  }
  if (o.bed) { const zb = c3 - 0.05, len = zb + L - 0.1; k.box(0, o.tail - 0.05, zb - len / 2, W * 1.55, 0.18, len, 0x1c1e20); }
  if (o.taxi) k.box(0, H + 0.09, 0.05, 0.62, 0.17, 0.2, 0xffe9a0, P.sign);
  if (s.kind === 'suv' || s.kind === 'pickup') for (const sd of [1, -1]) k.bar([sd * wt * 0.93, H + 0.05, c1 - 0.05], [sd * wt * 0.93, H + 0.05, c2 + 0.1], 0.02, 0x2a2c30);
  if (s.kind === 'sports') k.box(0, o.tail + 0.17, -L + 0.2, s.W * 0.82, 0.03, 0.24, 0xffffff, P.paint).box(W * 0.6, o.tail + 0.08, -L + 0.22, 0.04, 0.18, 0.1, 0x222222).box(-W * 0.6, o.tail + 0.08, -L + 0.22, 0.04, 0.18, 0.1, 0x222222);
  return k.geo();
}

function bus(s: VSpec): THREE.BufferGeometry {
  const k = new VKit(), W = s.W / 2, L = s.L / 2, H = s.H, y0 = 0.32;
  const sec = (w: number, t: number): [number, number][] => [[0, y0], [w * 0.94, y0], [w, y0 + 0.12], [w, H - 0.32], [w * 0.95, H - 0.1], [w * 0.8, t], [0, t + 0.03]];
  k.loft([{ z: L, p: sec(W * 0.9, H - 0.06) }, { z: L - 0.14, p: sec(W * 0.985, H) }, { z: L - 0.5, p: sec(W, H) }, { z: 0, p: sec(W, H) }, { z: -L + 0.3, p: sec(W, H) }, { z: -L, p: sec(W * 0.95, H - 0.06) }], 0xffffff, P.paint, 0.5);
  const G = 0x12191f;
  for (const sd of [1, -1]) {
    for (let i = 0; i < 6; i++) { const z = L - 1.35 - i * 1.36; k.box(sd * (W + 0.004), 1.95, z - 0.1, 0.012, 1.0, 1.24, G, P.glass); }
    k.box(sd * (W + 0.006), 0.82, 0, 0.012, 0.16, s.L - 0.9, 0xf4f4f0);
    k.box(sd * W * 0.72, 0.78, L - 0.0, 0.42, 0.2, 0.05, 0xf2f4f6, P.head).box(sd * W * 0.76, 1.05, -L, 0.24, 0.4, 0.05, 0x8a1a16, P.brake).box(sd * W * 0.76, 0.72, -L, 0.24, 0.14, 0.05, 0xd8882a, sd > 0 ? P.indL : P.indR).box(sd * W * 0.9, 1.02, L - 0.03, 0.14, 0.12, 0.06, 0xd8882a, sd > 0 ? P.indL : P.indR);
    k.box(sd * (W + 0.18), 2.15, L - 0.05, 0.12, 0.4, 0.16, 0x1c1e20);
  }
  k.box(0, 1.95, L + 0.012, W * 1.75, 1.15, 0.02, G, P.glass).box(0, 2.72, L - 0.0, W * 1.4, 0.24, 0.04, 0xffb84a, P.sign).box(0, 2.05, -L - 0.008, W * 1.5, 0.8, 0.015, G, P.glass).box(0, 0.5, L + 0.0, W * 1.8, 0.24, 0.06, 0x26282b);
  // passenger doors on the kerb side (right, -x): two leaves hinged with the door uniform
  for (const [z, w] of [[L - 0.85, 1.05], [0.2, 1.25]]) {
    k.box(-(W + 0.004), 1.35, z, 0.014, 2.0, w, 0x0b0d0f);
    k.box(-(W + 0.018), 1.35, z + w / 4, 0.02, 1.98, w / 2 - 0.02, 0x4a626e, P.glass, 0, 0, 0, 6, -(W + 0.018), 0, z + w / 2).box(-(W + 0.018), 1.35, z - w / 4, 0.02, 1.98, w / 2 - 0.02, 0x4a626e, P.glass, 0, 0, 0, 7, -(W + 0.018), 0, z - w / 2);
  }
  let i = 1;
  for (const z of [s.wb / 2 + 0.2, -s.wb / 2 + 0.2]) for (const sd of [1, -1]) {
    k.add(new THREE.CylinderGeometry(s.r * 1.14, s.r * 1.14, 0.012, 20).rotateZ(Math.PI / 2).translate(sd * (W + 0.004), s.r + 0.02, z), 0x0c0d0e);
    k.wheel(sd * (W - 0.13), s.r, z, s.r, 0.3, i++, 0x9aa0a6);
  }
  return k.geo();
}

function twoWheeler(s: VSpec): THREE.BufferGeometry {
  const k = new VKit(), f = s.wb / 2, r = s.r, D = 0x202226, S = 0xb8bdc2;
  const fork = [0, r, f];
  // wheel index 1 = steered front, 3 = rear; part of the handlebar group uses index 8 (steer only)
  if (s.kind === 'bicycle' || s.kind === 'mtb') {
    const mt = s.kind === 'mtb', w = mt ? 0.055 : 0.035;
    k.wheel(0, r, f, r, w, 1, S, true).wheel(0, r, -f, r, w, 3, S, true);
    const bb = [0, 0.29, -0.08], seat = [0, 0.82, -0.27], head = [0, 0.8, f - 0.21], hd2 = [0, 0.68, f - 0.17], T = mt ? 0.022 : 0.017;
    for (const [a, b] of [[bb, seat], [seat, head], [bb, hd2]]) k.bar(a, b, T, 0xffffff, P.paint);
    for (const x of [0.05, -0.05]) k.bar([x, r, -f], [x * 0.5, 0.3, -0.1], 0.01, 0xffffff, P.paint).bar([x, r, -f], [x * 0.4, 0.78, -0.26], 0.01, 0xffffff, P.paint).bar([x, r, f], [x, 0.66, f - 0.16], mt ? 0.02 : 0.013, mt ? D : 0xffffff, mt ? P.fix : P.paint, 8, fork);
    k.bar([0, 0.6, f - 0.14], [0, 0.98, f - 0.24], 0.016, D, P.fix, 8, fork).bar([-0.29, 1.0, f - 0.25], [0.29, 1.0, f - 0.25], 0.014, D, P.fix, 8, fork).box(0.27, 1.0, f - 0.27, 0.11, 0.035, 0.035, 0x3a2a20, P.fix, 0, 0, 0, 8, ...(fork as [number, number, number])).box(-0.27, 1.0, f - 0.27, 0.11, 0.035, 0.035, 0x3a2a20, P.fix, 0, 0, 0, 8, ...(fork as [number, number, number]));
    k.bar(seat, [0, 0.92, -0.29], 0.013, S).box(0, 0.94, -0.3, 0.13, 0.05, 0.25, 0x241c18);
    k.add(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16).rotateZ(Math.PI / 2).translate(0.05, 0.29, -0.08), S, P.chrome, 9, 0.05, 0.29, -0.08);
    for (const sd of [1, -1]) k.bar([sd * 0.07, 0.29, -0.08], [sd * 0.08, 0.29 + sd * 0.17, -0.08], 0.01, S, P.chrome, 9, [0, 0.29, -0.08]).box(sd * 0.12, 0.29 + sd * 0.17, -0.08, 0.09, 0.02, 0.08, D, P.fix, 0, 0, 0, 9, 0, 0.29, -0.08);
    if (!mt) { k.box(0, 0.76, -f - 0.02, 0.13, 0.015, 0.34, D).box(0, 0.84, f - 0.08, 0.06, 0.06, 0.06, 0xf4f4ee, P.head, 0, 0, 0, 8, ...(fork as [number, number, number])).box(0, 0.7, -f - 0.2, 0.05, 0.05, 0.03, 0x9a1a16, P.brake); for (const [z, a] of [[f, 0.2], [-f, 0.2]] as [number, number][]) k.add(new THREE.TorusGeometry(r + 0.03, 0.02, 4, 12, 2.2).rotateY(Math.PI / 2).rotateX(a - 0.6).translate(0, r, z), 0xffffff, P.paint, z > 0 ? 8 : 0, 0, r, f); }
    return k.geo();
  }
  if (s.kind === 'moto') {
    k.wheel(0, r, f, r, 0.12, 1, S).wheel(0, r, -f, r, 0.16, 3, S);
    for (const x of [0.09, -0.09]) k.bar([x, r, f], [x, 0.86, f - 0.3], 0.028, S, P.chrome, 8, fork).bar([x, r, -f], [x, 0.42, -0.15], 0.03, D);
    k.box(0, 0.44, 0.08, 0.3, 0.36, 0.42, 0x33363a).box(0, 0.62, -0.02, 0.22, 0.12, 0.6, D);
    k.add(new THREE.SphereGeometry(0.2, 14, 10).scale(0.8, 0.72, 1.35).translate(0, 0.86, 0.13), 0xffffff, P.paint, 0, 0, 0, 0, 1.5);
    k.box(0, 0.79, -0.32, 0.25, 0.08, 0.5, 0x1a1512).box(0, 0.86, -0.62, 0.2, 0.09, 0.28, 0xffffff, P.paint, 0.3).box(0, 0.86, -0.78, 0.16, 0.07, 0.04, 0x9a1a16, P.brake);
    k.bar([-0.36, 1.04, f - 0.34], [0.36, 1.04, f - 0.34], 0.016, D, P.fix, 8, fork).box(0.33, 1.04, f - 0.35, 0.13, 0.04, 0.04, 0x111111, P.fix, 0, 0, 0, 8, ...(fork as [number, number, number])).box(-0.33, 1.04, f - 0.35, 0.13, 0.04, 0.04, 0x111111, P.fix, 0, 0, 0, 8, ...(fork as [number, number, number]));
    k.add(new THREE.CylinderGeometry(0.1, 0.08, 0.12, 16).rotateX(Math.PI / 2).translate(0, 0.9, f - 0.16), 0xf4f4ee, P.head, 8, 0, r, f);
    k.bar([-0.14, 0.32, 0.1], [-0.17, 0.42, -0.72], 0.045, S, P.chrome).box(0, r * 2 + 0.03, f, 0.13, 0.025, 0.38, 0xffffff, P.paint, 0, 0, 0, 8, ...(fork as [number, number, number]));
    for (const x of [0.24, -0.24]) k.box(x, 0.86, f - 0.24, 0.05, 0.04, 0.05, 0xd8882a, x > 0 ? P.indL : P.indR, 0, 0, 0, 8, ...(fork as [number, number, number])).box(x * 0.6, 0.78, -0.74, 0.05, 0.04, 0.05, 0xd8882a, x > 0 ? P.indL : P.indR).box(x * 1.2, 1.2, f - 0.36, 0.13, 0.08, 0.02, D, P.fix, 0, 0, 0, 8, ...(fork as [number, number, number]));
    return k.geo();
  }
  // scooter
  k.wheel(0, r, f, r, 0.1, 1, S).wheel(0, r, -f, r, 0.11, 3, S);
  k.box(0, 0.26, 0.08, 0.32, 0.07, 0.52, 0x2a2c30).box(0, 0.62, 0.36, 0.42, 0.66, 0.06, 0xffffff, P.paint, -0.24).box(0, 0.44, -0.4, 0.34, 0.4, 0.62, 0xffffff, P.paint, 0.06).box(0, 0.72, -0.36, 0.3, 0.12, 0.66, 0x1a1512).box(0, 0.55, -0.74, 0.2, 0.09, 0.04, 0x9a1a16, P.brake);
  k.bar([0, r, f], [0, 0.98, f - 0.26], 0.03, D, P.fix, 8, fork).bar([-0.32, 1.0, f - 0.28], [0.32, 1.0, f - 0.28], 0.016, D, P.fix, 8, fork).box(0, 0.95, f - 0.22, 0.26, 0.17, 0.15, 0xffffff, P.paint, 0, 0, 0, 8, ...(fork as [number, number, number])).box(0, 0.95, f - 0.14, 0.14, 0.1, 0.04, 0xf4f4ee, P.head, 0, 0, 0, 8, ...(fork as [number, number, number])).box(0, 0.36, f - 0.02, 0.17, 0.12, 0.42, 0xffffff, P.paint, 0, 0, 0, 8, ...(fork as [number, number, number]));
  for (const x of [0.22, -0.22]) k.box(x, 1.12, f - 0.28, 0.12, 0.09, 0.02, D, P.fix, 0, 0, 0, 8, ...(fork as [number, number, number])).box(x * 0.7, 0.52, -0.73, 0.06, 0.05, 0.04, 0xd8882a, x > 0 ? P.indL : P.indR).box(x * 0.8, 0.8, 0.41, 0.06, 0.05, 0.04, 0xd8882a, x > 0 ? P.indL : P.indR);
  return k.geo();
}

const cache = new Map<VKind, THREE.BufferGeometry>();
export function vehicleGeometry(kind: VKind): THREE.BufferGeometry {
  let g = cache.get(kind);
  if (g) return g;
  const s = SPECS[kind];
  switch (kind) {
    case 'hatch': g = car(s, { nose: 0.74, hood: 0.95, belt: 0.97, tail: 1.0, cab: [0.98, 0.32, -1.25, -1.86] }); break;
    case 'sedan': g = car(s, { nose: 0.72, hood: 0.94, belt: 0.95, tail: 0.98, cab: [1.02, 0.28, -1.0, -1.72] }); break;
    case 'taxi': g = car(s, { nose: 0.72, hood: 0.94, belt: 0.95, tail: 0.98, cab: [1.02, 0.28, -1.0, -1.72], taxi: true }); break;
    case 'suv': g = car(s, { nose: 0.95, hood: 1.1, belt: 1.12, tail: 1.13, cab: [0.98, 0.4, -1.6, -2.12], clear: 0.27 }); break;
    case 'van': g = car(s, { nose: 0.98, hood: 1.2, belt: 1.24, tail: 1.24, cab: [1.86, 1.12, -2.56, -2.58], clear: 0.24, doors: 2, box: true }); break;
    case 'pickup': g = car(s, { nose: 0.98, hood: 1.12, belt: 1.13, tail: 1.1, cab: [1.12, 0.52, -0.72, -0.95], clear: 0.3, bed: true }); break;
    case 'sports': g = car(s, { nose: 0.6, hood: 0.82, belt: 0.84, tail: 0.88, cab: [0.72, -0.12, -0.72, -1.7], clear: 0.13, doors: 2 }); break;
    case 'retro': g = car(s, { nose: 0.8, hood: 0.9, belt: 0.92, tail: 0.86, cab: [0.62, 0.22, -0.72, -1.05], clear: 0.21, doors: 2, round: 1.4 }); break;
    case 'bus': g = bus(s); break;
    default: g = twoWheeler(s);
  }
  cache.set(kind, g);
  return g;
}

export interface VUniforms { uPaint: { value: THREE.Color }; uSpin: { value: number }; uSteer: { value: number }; uDoor: { value: number }; uLight: { value: THREE.Vector4 }; uInd: { value: THREE.Vector2 }; uDirt: { value: number }; uCrank: { value: number } }

/** One shader for every vehicle: wheels, steering, doors, lamps and paint are driven by a handful of uniforms. */
export function vehicleMaterial(instanced = false): { mat: THREE.MeshStandardMaterial; u: VUniforms } {
  const u: VUniforms = { uPaint: { value: new THREE.Color(0xffffff) }, uSpin: { value: 0 }, uSteer: { value: 0 }, uDoor: { value: 0 }, uLight: { value: new THREE.Vector4() }, uInd: { value: new THREE.Vector2() }, uDirt: { value: 0 }, uCrank: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  mat.envMapIntensity = 1.6;
  const rot = `
    mat3 rX(float a){ float c = cos(a), s = sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
    mat3 rY(float a){ float c = cos(a), s = sin(a); return mat3(c,0.0,-s, 0.0,1.0,0.0, s,0.0,c); }
    attribute float aPart; attribute vec4 aW; uniform float uSpin, uSteer, uDoor, uCrank; varying float vPart; varying float vY;
    mat3 partM(){ float w = aW.w; if (w < 0.5) return mat3(1.0); if (w < 2.5) return rY(uSteer) * rX(uSpin); if (w < 4.5) return rX(uSpin); if (w < 5.5) return rY(uDoor * 1.15); if (w < 6.5) return rY(uDoor * 1.45); if (w < 7.5) return rY(-uDoor * 1.45); if (w < 8.5) return rY(uSteer); return rX(uCrank); }
  `;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = rot + sh.vertexShader.replace('#include <beginnormal_vertex>', 'mat3 pm = partM();\nvec3 objectNormal = pm * normal;').replace('#include <begin_vertex>', 'vec3 transformed = pm * (position - aW.xyz) + aW.xyz; vPart = aPart; vY = position.y;');
    if (instanced) sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', 'vColor = vec4(color, 1.0);\n#ifdef USE_INSTANCING_COLOR\nif (abs(aPart - 1.0) < 0.5) vColor.rgb = instanceColor.rgb;\n#endif');
    sh.fragmentShader = `varying float vPart; varying float vY; uniform vec3 uPaint; uniform vec4 uLight; uniform vec2 uInd; uniform float uDirt;\n` + sh.fragmentShader
      .replace('#include <color_fragment>', 
        '#include <color_fragment>\nfloat pid = floor(vPart + 0.5);' + (instanced ? '' : ' if (pid == 1.0) diffuseColor.rgb = uPaint;'))
      .replace('#include <roughnessmap_fragment>', `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.25, 0.18), uDirt * smoothstep(1.0, 0.2, vY) * 0.6);
        float roughnessFactor = pid == 1.0 ? 0.34 + uDirt * 0.4 : pid == 2.0 ? 0.08 : pid == 8.0 ? 0.3 : (pid >= 3.0 && pid <= 7.0) ? 0.25 : 0.8;`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = pid == 1.0 ? 0.35 : pid == 2.0 ? 0.5 : pid == 8.0 ? 0.85 : 0.0;')
      .replace('#include <emissivemap_fragment>', `
        if (pid == 3.0) totalEmissiveRadiance += vec3(1.0, 0.95, 0.82) * uLight.x * 2.6;
        else if (pid == 4.0) totalEmissiveRadiance += vec3(1.0, 0.05, 0.03) * (uLight.x * 0.35 + uLight.y * 2.4);
        else if (pid == 5.0) totalEmissiveRadiance += vec3(1.0) * uLight.z * 1.6;
        else if (pid == 6.0) totalEmissiveRadiance += vec3(1.0, 0.5, 0.05) * uInd.x * 2.2;
        else if (pid == 7.0) totalEmissiveRadiance += vec3(1.0, 0.5, 0.05) * uInd.y * 2.2;
        else if (pid == 9.0) totalEmissiveRadiance += diffuseColor.rgb * (0.25 + uLight.w);`);
  };
  mat.customProgramCacheKey = () => (instanced ? 'veh-i' : 'veh');
  return { mat, u };
}
