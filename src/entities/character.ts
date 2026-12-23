import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp, pick, type Rng, rng, TAU } from '../core/math';

export interface Look {
  female: boolean; height: number; build: number; skin: number; hair: number; hairStyle: number; top: number; topStyle: number;
  bottom: number; bottomStyle: number; shoes: number; accent: number; hat: number; glasses: boolean; bag: boolean; beard: boolean;
}
export const SKINS = [0xf0cdb0, 0xe8bd98, 0xd9a77f, 0xc08a62, 0x8d5a3c, 0xf6d9c4];
export const HAIRS = [0x2a1c14, 0x4a3020, 0x7a5230, 0xb08a4e, 0xd8bc7a, 0x8e8a86, 0xcfcac4, 0x6e2a18, 0x15120f];
export const CLOTH = [0x2f4a6d, 0x8c2f2f, 0x3d6b4a, 0xd8d2c4, 0x2b2b30, 0xc77b30, 0x6d5a86, 0x4d7c8a, 0xb7a077, 0x9a3f5d, 0xe0e0e0, 0x5b6b3a, 0x27506b, 0xc9a227];
export const PANTS = [0x2c3a52, 0x2a2a2e, 0x5b5145, 0x6d6a62, 0x3a4438, 0x1d2433, 0x8a7c62];
export const SHOES = [0x222224, 0x4a3324, 0xd9d9d6, 0x7a2f2a, 0x31445e];

export function randomLook(r: Rng, age = 35, sex?: boolean): Look {
  const female = sex ?? r() < 0.5, old = age > 62;
  return {
    female, height: (female ? 1.66 : 1.78) * (0.94 + r() * 0.12), build: 0.92 + r() * 0.24 + (old ? 0.05 : 0), skin: pick(r, SKINS.slice(0, 4)),
    hair: old ? pick(r, [0x8e8a86, 0xcfcac4, 0xb9b4ae]) : pick(r, HAIRS), hairStyle: female ? pick(r, [1, 1, 2, 4, 0]) : old && r() < 0.4 ? 3 : 0,
    top: pick(r, CLOTH), topStyle: r() < 0.55 ? 0 : 1, bottom: pick(r, PANTS), bottomStyle: female && r() < 0.35 ? 2 : r() < 0.18 ? 1 : 0,
    shoes: pick(r, SHOES), accent: pick(r, CLOTH), hat: r() < 0.14 ? 1 : 0, glasses: r() < 0.2, bag: r() < 0.16, beard: !female && r() < 0.3,
  };
}

// ---------------------------------------------------------------------------------------------- geometry
const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, uaL: 5, laL: 6, haL: 7, uaR: 8, laR: 9, haR: 10, thL: 11, shL: 12, ftL: 13, thR: 14, shR: 15, ftR: 16 };
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15];
const JOINT: [number, number, number][] = [
  [0, 0.95, 0], [0, 1.07, 0], [0, 1.24, 0], [0, 1.47, -0.005], [0, 1.555, 0.005], [0.2, 1.415, 0], [0.222, 1.14, 0], [0.232, 0.885, 0], [-0.2, 1.415, 0],
  [-0.222, 1.14, 0], [-0.232, 0.885, 0], [0.09, 0.92, 0], [0.095, 0.5, 0], [0.098, 0.085, -0.01], [-0.09, 0.92, 0], [-0.095, 0.5, 0], [-0.098, 0.085, -0.01],
];
type W = [number, number, number?]; // boneA, boneB, blend
interface Ring { x?: number; y: number; z?: number; rx: number; rz: number; w: W; sq?: number }

class Builder {
  p: number[] = [];
  part: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  ix: number[] = [];
  vert(x: number, y: number, z: number, part: number, w: W) {
    this.p.push(x, y, z);
    this.part.push(part);
    const k = w[2] ?? 0;
    this.si.push(w[0], w[1], 0, 0);
    this.sw.push(1 - k, k, 0, 0);
    return this.p.length / 3 - 1;
  }
  /** vertical loft through elliptic rings, capped at both ends */
  loft(rings: Ring[], part: number, seg = 12, arc: [number, number] = [0, TAU]) {
    const full = arc[1] - arc[0] > 6.2, n = full ? seg : seg + 1, start = this.p.length / 3;
    for (const r of rings)
      for (let i = 0; i < n; i++) {
        const a = arc[0] + ((arc[1] - arc[0]) * i) / seg, q = r.sq ?? 0, c = Math.cos(a), s = Math.sin(a), k = 1 + q * Math.abs(Math.sin(2 * a)) * 0.22;
        this.vert((r.x ?? 0) + c * r.rx * k, r.y, (r.z ?? 0) + s * r.rz * k, part, r.w);
      }
    for (let j = 0; j < rings.length - 1; j++)
      for (let i = 0; i < seg; i++) {
        const a = start + j * n + i, b = start + j * n + ((i + 1) % n), c = a + n, d = b + n;
        if (rings[j + 1].y > rings[j].y) this.ix.push(a, c, b, b, c, d);
        else this.ix.push(a, b, c, b, d, c);
      }
    if (!full) return;
    const up = rings[rings.length - 1].y > rings[0].y;
    for (const [j, flip] of [[0, up], [rings.length - 1, !up]] as [number, boolean][]) {
      const r = rings[j], c = this.vert(r.x ?? 0, r.y, r.z ?? 0, part, r.w), o = start + j * n;
      for (let i = 0; i < seg; i++) flip ? this.ix.push(c, o + i, o + ((i + 1) % n)) : this.ix.push(c, o + ((i + 1) % n), o + i);
    }
  }
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, part: number, w: W, seg = 8) {
    const R: Ring[] = [];
    for (let j = 0; j <= 5; j++) {
      const a = -Math.PI / 2 + (Math.PI * j) / 5;
      R.push({ x, y: y + Math.sin(a) * ry, z, rx: Math.max(0.0005, Math.cos(a) * rx), rz: Math.max(0.0005, Math.cos(a) * rz), w });
    }
    this.loft(R, part, seg);
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, part: number, w: W) {
    this.loft([{ x, y: y - sy / 2, z, rx: sx / 1.42, rz: sz / 1.42, w }, { x, y: y + sy / 2, z, rx: sx / 1.42, rz: sz / 1.42, w }].map((r) => ({ ...r })), part, 4, [Math.PI / 4, Math.PI / 4 + TAU]);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.ix);
    g.computeVertexNormals();
    return g;
  }
}
const P = { skin: 0, hair: 1, top: 2, bottom: 3, shoes: 4, accent: 5, white: 6, dark: 7, lip: 8 };

function buildBody(l: Look): THREE.BufferGeometry {
  const b = new Builder(), f = l.female, sh = f ? 0.92 : 1, hip = f ? 1.07 : 1, wa = f ? 0.88 : 1, k = l.build;
  const H = B.hips, S = B.spine, C = B.chest;
  const r = (y: number, rx: number, rz: number, w: W, z = 0): Ring => ({ y, rx: rx * k, rz: rz * k, w, z, sq: 0.35 });
  // trousers seat
  b.loft([r(0.845, 0.115, 0.095, [H, H]), r(0.88, 0.152 * hip, 0.112, [H, H]), r(0.95, 0.158 * hip, 0.114, [H, H]), r(1.01, 0.148 * hip, 0.108, [H, S, 0.4])], P.bottom, 14);
  // upper garment
  const hem = l.topStyle === 2 ? 0.8 : 0.93;
  b.loft([
    r(hem, 0.168 * hip, 0.124, [H, H]), r(1.0, 0.16 * hip * wa ** 0.5, 0.117, [H, S, 0.4]), r(1.08, 0.148 * wa, 0.11, [S, S]), r(1.17, 0.152 * wa, 0.111, [S, C, 0.5]),
    r(1.27, 0.168 * sh, 0.12 + (f ? 0.012 : 0), [C, C], f ? 0.012 : 0), r(1.35, 0.19 * sh, 0.119 + (f ? 0.006 : 0), [C, C], f ? 0.006 : 0), r(1.412, 0.193 * sh, 0.1, [C, C]),
    r(1.452, 0.14 * sh, 0.084, [C, C]), r(1.478, 0.074, 0.068, [C, B.neck, 0.4]),
  ], P.top, 16);
  if (l.topStyle >= 1) b.loft([r(1.462, 0.07, 0.066, [C, B.neck, 0.4]), r(1.5, 0.068, 0.066, [C, B.neck, 0.6], 0.004), r(1.468, 0.082, 0.078, [C, B.neck, 0.4])], l.topStyle === 2 ? P.accent : P.top, 12);
  // neck + head
  const N: W = [B.neck, B.head, 0.3], D: W = [B.head, B.head];
  b.loft([{ y: 1.45, rx: 0.056, rz: 0.055, w: [C, B.neck, 0.6] }, { y: 1.5, rx: 0.05, rz: 0.052, z: 0.002, w: N }, { y: 1.57, rx: 0.052, rz: 0.054, z: 0.004, w: D }], P.skin, 10);
  const hd: Ring[] = [
    { y: 1.536, rx: 0.03, rz: 0.03, z: 0.05, w: D }, { y: 1.552, rx: 0.05, rz: 0.058, z: 0.034, w: D }, { y: 1.585, rx: f ? 0.062 : 0.067, rz: 0.081, z: 0.018, w: D },
    { y: 1.625, rx: 0.073, rz: 0.092, z: 0.008, w: D }, { y: 1.67, rx: 0.0765, rz: 0.0955, z: 0.002, w: D }, { y: 1.715, rx: 0.075, rz: 0.0935, z: -0.003, w: D },
    { y: 1.755, rx: 0.064, rz: 0.08, z: -0.006, w: D }, { y: 1.785, rx: 0.04, rz: 0.052, z: -0.008, w: D }, { y: 1.796, rx: 0.004, rz: 0.004, z: -0.008, w: D },
  ];
  b.loft(hd, P.skin, 16);
  for (const s of [-1, 1]) {
    b.ball(s * 0.0775, 1.655, 0.0, 0.011, 0.028, 0.018, P.skin, D, 6);
    b.ball(s * 0.0305, 1.669, 0.0835, 0.0135, 0.0088, 0.0105, P.white, D, 8);
    b.ball(s * 0.0302, 1.669, 0.0915, 0.0062, 0.0064, 0.0045, P.dark, D, 6);
    b.box(s * 0.0315, 1.6885, 0.0905, 0.03, 0.0045, 0.006, P.hair, D);
    if (l.glasses) b.loft([{ x: s * 0.031, y: 1.65, z: 0.101, rx: 0.022, rz: 0.002, w: D }, { x: s * 0.031, y: 1.687, z: 0.101, rx: 0.022, rz: 0.002, w: D }], P.dark, 8);
  }
  if (l.glasses) b.box(0, 1.675, 0.102, 0.02, 0.004, 0.003, P.dark, D);
  b.loft([{ y: 1.628, rx: 0.0125, rz: 0.013, z: 0.1, w: D }, { y: 1.638, rx: 0.0125, rz: 0.015, z: 0.1, w: D }, { y: 1.675, rx: 0.006, rz: 0.008, z: 0.093, w: D }], P.skin, 6);
  b.box(0, 1.601, 0.0915, f ? 0.034 : 0.038, 0.008, 0.008, P.lip, D);
  if (l.beard) b.loft([{ y: 1.53, rx: 0.036, rz: 0.036, z: 0.05, w: D }, { y: 1.552, rx: 0.055, rz: 0.063, z: 0.034, w: D }, { y: 1.592, rx: 0.069, rz: 0.0835, z: 0.0185, w: D }], P.hair, 14, [-0.35, Math.PI + 0.35]);
  // hair
  const hs = l.hairStyle;
  if (hs !== 3 || l.hat) {
    const part = l.hat ? P.accent : P.hair, g = 0.011 + (hs === 1 ? 0.004 : 0);
    b.loft([
      { y: l.hat ? 1.715 : 1.7, rx: 0.079 + g, rz: 0.094 + g, z: l.hat ? -0.002 : -0.014, w: D }, { y: 1.735, rx: 0.075 + g, rz: 0.09 + g, z: -0.01, w: D },
      { y: 1.77, rx: 0.06 + g, rz: 0.075 + g, z: -0.01, w: D }, { y: 1.8, rx: 0.036 + g, rz: 0.046 + g, z: -0.01, w: D }, { y: 1.814, rx: 0.004, rz: 0.004, z: -0.01, w: D },
    ], part, 16);
    if (l.hat) b.loft([{ y: 1.718, z: 0.075, rx: 0.075, rz: 0.085, w: D }, { y: 1.727, z: 0.07, rx: 0.07, rz: 0.08, w: D }], P.accent, 12);
    // back of the head
    if (hs !== 3) b.loft([
      { y: hs === 1 ? 1.44 : 1.585, rx: hs === 1 ? 0.088 : 0.056, rz: hs === 1 ? 0.045 : 0.05, z: hs === 1 ? -0.07 : -0.047, w: hs === 1 ? [B.head, C, 0.45] : D },
      { y: hs === 1 ? 1.54 : 1.62, rx: hs === 1 ? 0.092 : 0.07, rz: hs === 1 ? 0.07 : 0.075, z: hs === 1 ? -0.052 : -0.033, w: hs === 1 ? [B.head, C, 0.15] : D },
      { y: 1.66, rx: 0.084, rz: 0.088, z: -0.026, w: D }, { y: 1.72, rx: 0.086, rz: 0.099, z: -0.016, w: D },
    ], P.hair, 14, [Math.PI - 0.32, TAU + 0.32]);
    if (hs === 2) b.loft([{ y: 1.7, z: -0.115, rx: 0.018, rz: 0.018, w: D }, { y: 1.64, z: -0.145, rx: 0.028, rz: 0.026, w: D }, { y: 1.54, z: -0.14, rx: 0.026, rz: 0.022, w: D }, { y: 1.46, z: -0.13, rx: 0.007, rz: 0.007, w: D }], P.hair, 8);
    if (hs === 4) b.ball(0, 1.765, -0.09, 0.04, 0.038, 0.038, P.hair, D, 10);
  }
  // arms
  for (const s of [1, -1]) {
    const U = s > 0 ? B.uaL : B.uaR, L = U + 1, G = U + 2, a = (y: number, rr: number, w: W, dx = 0): Ring => ({ x: s * (0.2 * sh + (1.415 - y) * 0.062 + dx), y, rx: rr * k, rz: rr * 1.06 * k, w });
    const long = l.topStyle !== 0;
    const shoulder = [a(1.452, 0.02, [C, U, 0.5], -0.045), a(1.44, 0.04, [C, U, 0.6], -0.03), a(1.41, 0.052, [C, U, 0.85], -0.014), a(1.35, 0.0525, [U, U], -0.007), a(1.27, 0.049, [U, U], -0.002)];
    if (long) b.loft([...shoulder, a(1.18, 0.046, [U, L, 0.2]), a(1.14, 0.045, [U, L, 0.5]), a(1.1, 0.044, [U, L, 0.85]), a(0.99, 0.04, [L, L]), a(0.9, 0.036, [L, L])], P.top, 10);
    else {
      b.loft([...shoulder, a(1.24, 0.053, [U, U])], P.top, 10);
      b.loft([a(1.26, 0.043, [U, U]), a(1.18, 0.039, [U, L, 0.2]), a(1.14, 0.038, [U, L, 0.5]), a(1.1, 0.039, [U, L, 0.85]), a(0.99, 0.034, [L, L]), a(0.89, 0.026, [L, G, 0.5])], P.skin, 10);
    }
    const hx = s * (0.2 * sh + 0.033);
    b.loft([{ x: hx, y: 0.905, rx: 0.02, rz: 0.028, w: [L, G, 0.5] }, { x: hx, y: 0.87, rx: 0.02, rz: 0.039, w: [G, G] }, { x: hx, y: 0.83, rx: 0.0175, rz: 0.04, w: [G, G] }, { x: hx - s * 0.006, y: 0.79, rx: 0.013, rz: 0.03, w: [G, G] }, { x: hx - s * 0.01, y: 0.77, rx: 0.006, rz: 0.016, w: [G, G] }], P.skin, 8);
    b.loft([{ x: hx - s * 0.012, y: 0.862, z: 0.036, rx: 0.011, rz: 0.012, w: [G, G] }, { x: hx - s * 0.016, y: 0.82, z: 0.05, rx: 0.008, rz: 0.009, w: [G, G] }], P.skin, 6);
  }
  // legs
  for (const s of [1, -1]) {
    const T = s > 0 ? B.thL : B.thR, K = T + 1, F = T + 2, x = (y: number) => s * lerp(0.098, 0.088 * hip, clamp((y - 0.1) / 0.8, 0, 1));
    const g = (y: number, rr: number, w: W, z = 0): Ring => ({ x: x(y), y, z, rx: rr * k, rz: rr * 1.06 * k, w });
    const st = l.bottomStyle, thigh = [g(0.935, 0.05, [H, T, 0.4]), g(0.9, 0.082, [H, T, 0.6]), g(0.82, 0.087, [T, T]), g(0.7, 0.076, [T, T])];
    if (st === 0) b.loft([...thigh, g(0.56, 0.064, [T, K, 0.15]), g(0.5, 0.061, [T, K, 0.5]), g(0.44, 0.06, [T, K, 0.85], -0.004), g(0.3, 0.055, [K, K], -0.008), g(0.12, 0.049, [K, K], -0.004), g(0.085, 0.051, [K, K], 0)], P.bottom, 12);
    else {
      if (st === 1) b.loft([...thigh, g(0.57, 0.08, [T, K, 0.1])], P.bottom, 12);
      b.loft([...(st === 2 ? thigh.slice(1) : []), g(0.62, 0.064, [T, T]), g(0.56, 0.057, [T, K, 0.15]), g(0.5, 0.053, [T, K, 0.5]), g(0.44, 0.052, [T, K, 0.85], -0.004), g(0.34, 0.054, [K, K], -0.014), g(0.2, 0.038, [K, K], -0.008), g(0.09, 0.034, [K, K], 0)], P.skin, 12);
    }
    const fx = s * 0.098, sh2 = (y: number, rx: number, rz: number, z: number, w: W = [F, F]): Ring => ({ x: fx, y, rx, rz, z, w, sq: 0.6 });
    b.loft([sh2(0.0, 0.043, 0.118, 0.045), sh2(0.022, 0.047, 0.125, 0.045), sh2(0.05, 0.045, 0.108, 0.034), sh2(0.075, 0.04, 0.07, 0.006), sh2(0.115, 0.043, 0.05, -0.008, [K, F, 0.5])], P.shoes, 12);
  }
  if (l.bottomStyle === 2) b.loft([r(1.0, 0.15 * hip, 0.112, [H, S, 0.3]), r(0.92, 0.17 * hip, 0.13, [H, H]), r(0.78, 0.2 * hip, 0.165, [H, H]), r(0.56, 0.235 * hip, 0.205, [H, H]), r(0.545, 0.225 * hip, 0.195, [H, H])], P.bottom, 16);
  if (l.bag) {
    b.box(0, 1.24, -0.165, 0.25, 0.34, 0.1, P.accent, [C, C]);
    for (const s of [-1, 1]) b.loft([{ x: s * 0.09, y: 1.16, z: 0.112, rx: 0.016, rz: 0.01, w: [C, C] }, { x: s * 0.095, y: 1.36, z: 0.115, rx: 0.016, rz: 0.01, w: [C, C] }, { x: s * 0.09, y: 1.46, z: 0.05, rx: 0.018, rz: 0.03, w: [C, C] }], P.accent, 6);
  }
  return b.build();
}

/** Body shapes are shared between people who look alike; the longest unused ones are thrown away. */
const geoCache = new Map<string, THREE.BufferGeometry>();
const KEEP = 72;
function bodyGeometry(l: Look) {
  const bq = Math.round(l.build * 12) / 12;
  const key = [l.female ? 1 : 0, bq, l.hairStyle, l.topStyle, l.bottomStyle, l.hat, l.glasses ? 1 : 0, l.bag ? 1 : 0, l.beard ? 1 : 0].join();
  const g = geoCache.get(key) ?? buildBody({ ...l, build: bq });
  geoCache.delete(key);
  geoCache.set(key, g);
  g.userData.users = (g.userData.users ?? 0) + 1;
  if (geoCache.size > KEEP) for (const [k, q] of geoCache) if (!q.userData.users) { q.dispose(); geoCache.delete(k); break; }
  return g;
}
const inverses = JOINT.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z));

function makeMaterial(l: Look): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
  const pal = { value: palette(l) };
  m.userData.pal = pal;
  m.onBeforeCompile = (s) => {
    s.uniforms.uPal = pal;
    s.vertexShader = 'attribute float aPart; varying float vPart;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart;');
    s.fragmentShader = 'varying float vPart; uniform vec3 uPal[9];\n' + s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb = uPal[int(vPart + 0.5)];')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPart > 5.5 && vPart < 7.5 ? 0.25 : vPart < 0.5 ? 0.6 : roughness;');
  };
  m.customProgramCacheKey = () => 'char1';
  return m;
}
const palette = (l: Look) => [l.skin, l.hair, l.top, l.bottom, l.shoes, l.accent, 0xf4f2ee, 0x1c1a1a, l.female ? 0xb8605c : new THREE.Color(l.skin).multiplyScalar(0.72).getHex()].map((h) => new THREE.Color(h));

export type Anim =
  | 'move' | 'jump' | 'swim' | 'sit' | 'drive' | 'ride' | 'moto' | 'talk' | 'wave' | 'phone' | 'fish' | 'lean' | 'exercise' | 'work' | 'cheer' | 'sleep' | 'shoot' | 'eat' | 'photo' | 'kick' | 'pick' | 'give';

/** Procedurally modelled + animated person. +z is forward, origin between the feet. */
export class Character {
  root = new THREE.Group();
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[] = [];
  anim: Anim = 'move';
  /** forward ground speed used by the gait */
  speed = 0;
  phase = Math.random() * TAU;
  time = Math.random() * 50;
  crank = 0;
  steer = 0;
  lookYaw = 0;
  lookPitch = 0;
  scale: number;
  /** seconds a one-shot overlay (wave, kick ...) keeps playing */
  private once: { a: Anim; t: number; d: number } | null = null;
  private cur = new Float32Array(17 * 3);
  private tgt = new Float32Array(17 * 3);
  private off = new Float32Array(3);
  private offT = new Float32Array(3);
  held: THREE.Object3D | null = null;

  constructor(public look: Look, shadow = true) {
    for (let i = 0; i < 17; i++) {
      const b = new THREE.Bone(), p = PARENT[i], j = JOINT[i], q = p < 0 ? [0, 0, 0] : JOINT[p];
      b.position.set(j[0] - q[0], j[1] - q[1], j[2] - q[2]);
      this.bones.push(b);
      if (p >= 0) this.bones[p].add(b);
    }
    this.mesh = new THREE.SkinnedMesh(bodyGeometry(look), makeMaterial(look));
    this.mesh.add(this.bones[0]);
    this.mesh.bind(new THREE.Skeleton(this.bones, inverses.map((m) => m.clone())), new THREE.Matrix4());
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.scale = look.height / 1.8;
    this.mesh.scale.setScalar(this.scale);
  }
  setLook(l: Look) {
    this.look = l;
    this.mesh.geometry.userData.users--;
    this.mesh.geometry = bodyGeometry(l);
    (this.mesh.material as THREE.Material).userData.pal.value = palette(l);
    this.scale = l.height / 1.8;
    this.mesh.scale.setScalar(this.scale);
  }
  dispose() {
    this.mesh.geometry.userData.users--;
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.skeleton.dispose();
  }
  play(a: Anim, d = 1.4) {
    this.once = { a, t: 0, d };
  }
  get busy() {
    return !!this.once;
  }
  hold(o: THREE.Object3D | null) {
    if (this.held) this.bones[B.haR].remove(this.held);
    this.held = o;
    if (o) this.bones[B.haR].add(o);
  }
  headWorld(v: THREE.Vector3) {
    return this.bones[B.head].getWorldPosition(v);
  }

  update(dt: number) {
    this.time += dt;
    const T = this.tgt, t = this.time, v = this.speed, av = Math.abs(v);
    T.fill(0);
    this.offT.fill(0);
    const set = (b: number, x: number, y = 0, z = 0) => ((T[b * 3] = x), (T[b * 3 + 1] = y), (T[b * 3 + 2] = z));
    let a = this.anim, lam = 14;
    if (this.once) {
      this.once.t += dt;
      if (this.once.t > this.once.d) this.once = null;
    }
    const breath = Math.sin(t * 1.7) * 0.012;
    if (a === 'move' || a === 'talk' || a === 'phone' || a === 'photo') {
      this.phase += dt * TAU * (av > 0.05 ? Math.min(1.75, 0.55 + 0.29 * av) : 0) * Math.sign(v || 1);
      const w = clamp(av / 1.3, 0, 1), run = clamp((av - 2) / 3, 0, 1), p = this.phase, s = Math.sin(p), c = Math.cos(p), A = w * lerp(0.44, 0.86, run);
      const sw = 0.055 * (1 - w);
      set(B.thL, -s * A - run * 0.18, 0, sw * 0.6);
      set(B.thR, s * A - run * 0.18, 0, -sw * 0.6);
      const kn = (q: number, k: number) => w * (lerp(0.12, 0.35, run) + lerp(0.62, 1.35, run) * Math.max(0, q) + lerp(0, 0.2, run) * k);
      set(B.shL, kn(c, Math.max(0, -s)));
      set(B.shR, kn(-c, Math.max(0, s)));
      set(B.ftL, w * (0.22 * Math.max(0, -c) * -s + 0.12 * s));
      set(B.ftR, w * (0.22 * Math.max(0, c) * s - 0.12 * s));
      const arm = w * lerp(0.42, 0.85, run), el = lerp(0.16, 1.45, run) * lerp(0.7, 1, w);
      set(B.uaL, s * arm + breath, 0, -0.03 + run * 0.13);
      set(B.uaR, -s * arm + breath, 0, 0.03 - run * 0.13);
      set(B.laL, -el - Math.max(0, -s) * 0.25 * w);
      set(B.laR, -el - Math.max(0, s) * 0.25 * w);
      set(B.hips, 0, s * 0.07 * w, 0);
      set(B.spine, run * 0.11 + breath, -s * 0.06 * w, 0);
      set(B.chest, run * 0.08 + breath, -s * 0.08 * w, 0);
      this.offT[1] = w * (lerp(0.016, 0.045, run) * Math.cos(p * 2) - lerp(0.018, 0.055, run));
      if (w < 0.1) set(B.hips, 0, 0, Math.sin(t * 0.55) * 0.018);
      lam = 20;
      if (a === 'talk') {
        const g = Math.sin(t * 2.3) * Math.sin(t * 0.9 + 1);
        set(B.uaR, -0.45 - g * 0.3, 0.1, -0.18);
        set(B.laR, -1.15 - g * 0.35, 0.3);
        set(B.uaL, -0.2 + g * 0.1, 0, 0.12);
        set(B.laL, -0.7 + g * 0.3);
        set(B.head, Math.sin(t * 3.1) * 0.05, Math.sin(t * 0.8) * 0.08);
      } else if (a === 'phone') {
        set(B.uaR, -0.62, 0, 0.12);
        set(B.laR, -1.5, 0, 0.25);
        set(B.head, 0.38);
      } else if (a === 'photo') {
        set(B.uaR, -1.15, 0, 0.28);
        set(B.uaL, -1.15, 0, -0.28);
        set(B.laR, -1.05, 0, 0.35);
        set(B.laL, -1.05, 0, -0.35);
      }
    } else if (a === 'jump') {
      set(B.thL, -0.55);
      set(B.shL, 0.9);
      set(B.thR, 0.12);
      set(B.shR, 0.45);
      set(B.uaL, -0.7, 0, 0.55);
      set(B.uaR, -0.4, 0, -0.55);
      set(B.laL, -0.6);
      set(B.laR, -0.6);
      set(B.spine, 0.1);
    } else if (a === 'swim') {
      const m = clamp(av / 1.2, 0, 1);
      this.phase += dt * (2.4 + m * 2.8);
      const p = this.phase, tilt = lerp(0.35, 1.32, m);
      set(B.hips, tilt);
      this.offT[1] = lerp(-0.12, 0.02, m);
      this.offT[2] = -0.35 * m;
      set(B.thL, Math.sin(p * 2) * 0.32);
      set(B.thR, -Math.sin(p * 2) * 0.32);
      set(B.shL, 0.3 + 0.2 * Math.cos(p * 2));
      set(B.shR, 0.3 - 0.2 * Math.cos(p * 2));
      set(B.ftL, 0.6);
      set(B.ftR, 0.6);
      const f = m > 0.3;
      set(B.uaL, f ? -1.6 - Math.sin(p) * 1.4 : -0.5 - Math.sin(p) * 0.3, 0, 0.45);
      set(B.uaR, f ? -1.6 + Math.sin(p) * 1.4 : -0.5 + Math.sin(p) * 0.3, 0, -0.45);
      set(B.laL, -0.35 - 0.3 * Math.cos(p));
      set(B.laR, -0.35 + 0.3 * Math.cos(p));
      set(B.head, -tilt * 0.62);
    } else if (a === 'sit' || a === 'drive' || a === 'eat') {
      set(B.thL, -1.5, 0.06, 0.05);
      set(B.thR, -1.5, -0.06, -0.05);
      set(B.shL, a === 'drive' ? 1.05 : 1.45);
      set(B.shR, a === 'drive' ? 1.05 : 1.45);
      this.offT[1] = -0.5;
      set(B.spine, a === 'drive' ? -0.16 : -0.05 + breath);
      if (a === 'drive') {
        set(B.uaL, -1.05 - this.steer * 0.25, 0, -0.1);
        set(B.uaR, -1.05 + this.steer * 0.25, 0, 0.1);
        set(B.laL, -0.62);
        set(B.laR, -0.62);
      } else if (a === 'eat') {
        const m = Math.max(0, Math.sin(t * 1.3));
        set(B.uaR, -0.55 - m * 0.35, 0, 0.2);
        set(B.laR, -1.35 - m * 0.75, 0, 0.3);
        set(B.uaL, -0.45, 0, -0.1);
        set(B.laL, -1.1);
        set(B.head, 0.12 + m * 0.1);
      } else {
        set(B.uaL, -0.42, 0, 0.02);
        set(B.uaR, -0.42, 0, -0.02);
        set(B.laL, -0.75);
        set(B.laR, -0.75);
        set(B.head, Math.sin(t * 0.21) * 0.06, Math.sin(t * 0.37) * 0.35);
      }
    } else if (a === 'ride' || a === 'moto') {
      const m = a === 'moto', cr = this.crank;
      set(B.spine, m ? 0.18 : 0.42);
      set(B.chest, m ? 0.05 : 0.16);
      set(B.head, m ? -0.2 : -0.45);
      this.offT[1] = m ? -0.2 : 0.02;
      this.offT[2] = m ? -0.22 : -0.24;
      if (m) {
        set(B.thL, -1.25, 0.25, 0.1);
        set(B.thR, -1.25, -0.25, -0.1);
        set(B.shL, 1.35);
        set(B.shR, 1.35);
        set(B.uaL, -1.05, 0, 0.15);
        set(B.uaR, -1.05, 0, -0.15);
        set(B.laL, -0.45);
        set(B.laR, -0.45);
      } else {
        set(B.thL, -0.95 - Math.sin(cr) * 0.38);
        set(B.thR, -0.95 + Math.sin(cr) * 0.38);
        set(B.shL, 1.12 - Math.cos(cr) * 0.36);
        set(B.shR, 1.12 + Math.cos(cr) * 0.36);
        set(B.uaL, -1.55, 0, 0.12);
        set(B.uaR, -1.55, 0, -0.12);
        set(B.laL, -0.32);
        set(B.laR, -0.32);
      }
      lam = 30;
    } else if (a === 'fish') {
      const m = Math.sin(t * 0.7) * 0.04;
      set(B.uaR, -0.75 + m, 0, 0.18);
      set(B.laR, -0.95);
      set(B.uaL, -0.6 + m, 0, -0.2);
      set(B.laL, -1.15, 0, -0.3);
      set(B.spine, 0.05);
      set(B.head, 0.12);
    } else if (a === 'lean') {
      set(B.spine, 0.28 + breath);
      set(B.uaL, -1.0, 0, 0.1);
      set(B.uaR, -1.0, 0, -0.1);
      set(B.laL, -0.9);
      set(B.laR, -0.9);
      set(B.head, -0.05, Math.sin(t * 0.3) * 0.4);
    } else if (a === 'exercise') {
      const q = (Math.sin(t * 3.2) + 1) / 2;
      set(B.thL, -1.15 * q);
      set(B.thR, -1.15 * q);
      set(B.shL, 1.75 * q);
      set(B.shR, 1.75 * q);
      set(B.spine, 0.4 * q);
      set(B.uaL, -1.4 * q);
      set(B.uaR, -1.4 * q);
      this.offT[1] = -0.27 * q;
      lam = 18;
    } else if (a === 'work') {
      const q = Math.sin(t * 2.6);
      set(B.spine, 0.3);
      set(B.uaL, -0.9 + q * 0.2, 0, -0.05);
      set(B.uaR, -0.9 - q * 0.25, 0, 0.05);
      set(B.laL, -0.8);
      set(B.laR, -0.7 + q * 0.3);
      set(B.head, 0.25);
    } else if (a === 'sleep') {
      set(B.hips, -Math.PI / 2);
      this.offT[1] = -0.78;
      set(B.uaL, 0, 0, 0.15);
      set(B.uaR, 0, 0, -0.15);
      set(B.chest, breath * 2);
    }
    const o = this.once;
    if (o) {
      const q = o.t / o.d, e = Math.sin(Math.min(1, q * 1.0) * Math.PI);
      if (o.a === 'wave') {
        set(B.uaR, -0.35 * e, 0, -2.55 * Math.min(1, e * 1.6));
        set(B.laR, -0.25, 0, Math.sin(o.t * 13) * 0.42 - 0.2);
      } else if (o.a === 'cheer') {
        set(B.uaR, 0, 0, -2.7 * Math.min(1, e * 1.6));
        set(B.uaL, 0, 0, 2.7 * Math.min(1, e * 1.6));
        this.offT[1] = Math.abs(Math.sin(o.t * 8)) * 0.12;
      } else if (o.a === 'pick') {
        set(B.hips, 0.35 * e);
        set(B.spine, 0.75 * e);
        set(B.uaR, -1.1 * e, 0, 0.1);
        set(B.laR, -0.35 * e);
        set(B.thL, -0.75 * e);
        set(B.thR, -0.35 * e);
        set(B.shL, 0.8 * e);
        set(B.shR, 0.9 * e);
        this.offT[1] = -0.16 * e;
        lam = 20;
      } else if (o.a === 'give') {
        set(B.uaR, -1.25 * e, 0, 0.05);
        set(B.laR, -0.35 * e);
        set(B.uaL, -1.1 * e, 0, -0.05);
        set(B.laL, -0.5 * e);
      } else if (o.a === 'kick') {
        const k = q < 0.35 ? -q / 0.35 : lerp(-1, 1.5, clamp((q - 0.35) / 0.25, 0, 1)) * (q > 0.6 ? (1 - q) / 0.4 : 1);
        set(B.thR, -k * 0.95);
        set(B.shR, k < 0 ? 1.1 : 0.15);
        set(B.uaL, -k * 0.7, 0, 0.4);
        set(B.uaR, k * 0.5, 0, -0.4);
        lam = 26;
      } else if (o.a === 'shoot') {
        const k = clamp(q * 2.2, 0, 1);
        set(B.uaL, -1.2 - k * 1.5, 0, -0.12);
        set(B.uaR, -1.2 - k * 1.5, 0, 0.12);
        set(B.laL, -1.25 * (1 - k * 0.85));
        set(B.laR, -1.25 * (1 - k * 0.85));
        this.offT[1] = Math.sin(q * Math.PI) * 0.16;
        lam = 24;
      } else if (o.a === 'eat') {
        set(B.uaR, -0.75 * e, 0, 0.25 * e);
        set(B.laR, -2.1 * e, 0, 0.3 * e);
        set(B.head, 0.1 * e);
      } else if (o.a === 'work') {
        set(B.uaR, -1.1 * e);
        set(B.laR, -0.5 * e);
      }
    }
    if (a !== 'sleep' && a !== 'swim') {
      T[B.head * 3 + 1] += this.lookYaw * 0.65;
      T[B.neck * 3 + 1] += this.lookYaw * 0.35;
      T[B.head * 3] += this.lookPitch;
    }
    const q = 1 - Math.exp(-lam * dt);
    for (let i = 0; i < 17; i++) {
      const k = i * 3;
      this.cur[k] += (T[k] - this.cur[k]) * q;
      this.cur[k + 1] += (T[k + 1] - this.cur[k + 1]) * q;
      this.cur[k + 2] += (T[k + 2] - this.cur[k + 2]) * q;
      this.bones[i].rotation.set(this.cur[k], this.cur[k + 1], this.cur[k + 2]);
    }
    for (let i = 0; i < 3; i++) this.off[i] += (this.offT[i] - this.off[i]) * q;
    this.bones[0].position.set(this.off[0], JOINT[0][1] + this.off[1], this.off[2]);
  }
  /** make the head follow a world point (or relax) */
  lookAt(x: number | null, z: number, heading: number, dt: number) {
    let want = 0;
    if (x !== null) {
      const a = Math.atan2(x - this.root.position.x, z - this.root.position.z) - heading;
      const w = Math.atan2(Math.sin(a), Math.cos(a));
      want = Math.abs(w) < 1.7 ? clamp(w, -1.1, 1.1) : 0;
    }
    this.lookYaw = dampAngle(this.lookYaw, want, 6, dt);
    this.lookPitch = damp(this.lookPitch, 0, 6, dt);
  }
}
export const defaultLook = (): Look => ({
  ...randomLook(rng(4), 26), female: false, height: 1.79, build: 1, skin: SKINS[0], hair: HAIRS[1], hairStyle: 0, top: CLOTH[0], topStyle: 1, bottom: PANTS[1], bottomStyle: 0, shoes: SHOES[2], accent: CLOTH[5], hat: 0, glasses: false, bag: false, beard: false,
});
