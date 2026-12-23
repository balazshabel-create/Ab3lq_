import * as THREE from 'three';
import { hash2, rng, smooth } from '../core/math';
import { Cover, COVER_RGB } from './cover';
import { groundUniforms } from './ground';
import type { WorldIndex } from './index';
import type { MapData } from './mapdata';
import type { Collider, Surfaces } from './surfaces';
import type { TileListener } from './terrain';

export const vegUniforms = { uBare: { value: 0 }, uWind: { value: 0.3 }, uTime: { value: 0 }, uNear: { value: 58 }, uAutumn: groundUniforms.uAutumn, uSnow: groundUniforms.uSnow };

/** Plant kinds; h/w are the real size of the unit model, trunk is the collision radius. */
const KINDS = [
  { id: 'oak', h: 13, w: 11, trunk: 0.32, ever: 0 }, { id: 'ash', h: 16, w: 8, trunk: 0.24, ever: 0 }, { id: 'pine', h: 15, w: 7, trunk: 0.26, ever: 1 },
  { id: 'thuja', h: 7, w: 3.2, trunk: 0.3, ever: 1 }, { id: 'fruit', h: 4.8, w: 4.8, trunk: 0.14, ever: 0 }, { id: 'bush', h: 2, w: 2.8, trunk: 0, ever: 0 },
  { id: 'poplar', h: 20, w: 5, trunk: 0.3, ever: 0 }, { id: 'reed', h: 2.4, w: 2.4, trunk: 0, ever: 1 }, { id: 'vine', h: 1.7, w: 2.4, trunk: 0, ever: 0 },
  { id: 'robinia', h: 11, w: 8, trunk: 0.2, ever: 0 },
] as const;
const K = { oak: 0, ash: 1, pine: 2, thuja: 3, fruit: 4, bush: 5, poplar: 6, reed: 7, vine: 8, robinia: 9 };

const CELL = 256;
/** 4x3 atlas: leaves, needles, bark, grass / reed, wheat, flowers, small leaves / bare twigs */
function leafAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = CELL * 4;
  c.height = CELL * 3;
  const g = c.getContext('2d')!, r = rng(5);
  const at = (i: number, f: () => void) => { g.save(); g.translate((i % 4) * CELL, Math.floor(i / 4) * CELL); g.beginPath(); g.rect(0, 0, CELL, CELL); g.clip(); f(); g.restore(); };
  const leaf = (x: number, y: number, a: number, l: number, w: number, col: string) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, l, w, 0, 0, 7); g.fill(); g.restore(); };
  const cluster = (n: number, l: number, w: number, hue: number) => {
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 112, li = 42 + r() * 38 * (0.5 + (i / n) * 0.5);
      leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r() * 6.28, l * (0.7 + r() * 0.6), w * (0.7 + r() * 0.6), `hsl(${hue + r() * 16},${20 + r() * 18}%,${li}%)`);
    }
  };
  at(0, () => cluster(250, 14, 7.5, 76));
  at(1, () => {
    g.lineWidth = 2.2;
    for (let i = 0; i < 1100; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 100, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, b = r() * 6.28;
      g.strokeStyle = `hsl(${92 + r() * 24},${18 + r() * 14}%,${34 + r() * 34}%)`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(b) * 19, y + Math.sin(b) * 19);
      g.stroke();
    }
  });
  at(2, () => {
    g.fillStyle = '#8a7a68';
    g.fillRect(0, 0, CELL, CELL);
    for (let i = 0; i < 800; i++) (g.fillStyle = `rgba(${r() > 0.5 ? '40,30,22' : '190,175,155'},${r() * 0.28})`), g.fillRect(r() * CELL, r() * CELL, 2 + r() * 4, 12 + r() * 40);
  });
  const blades = (n: number, hue: number, sat: number, w: number, hMin: number, lean: number, li = 42) => {
    for (let i = 0; i < n; i++) {
      const x = 20 + r() * 216, h = 256 * (hMin + r() * (0.97 - hMin)), dx = (r() - 0.5) * lean;
      const q = g.createLinearGradient(0, 256, 0, 256 - h);
      q.addColorStop(0, `hsl(${hue},${sat}%,${li * 0.62}%)`);
      q.addColorStop(1, `hsl(${hue - 8 + r() * 14},${sat}%,${li + r() * 24}%)`);
      g.fillStyle = q;
      g.beginPath();
      g.moveTo(x - w, 256);
      g.quadraticCurveTo(x - w * 0.6, 256 - h * 0.6, x + dx, 256 - h);
      g.quadraticCurveTo(x + w * 0.8, 256 - h * 0.6, x + w, 256);
      g.fill();
    }
  };
  at(3, () => blades(46, 80, 26, 5, 0.3, 90));
  at(4, () => { blades(40, 70, 24, 4.5, 0.6, 40, 44); for (let i = 0; i < 9; i++) leaf(30 + r() * 196, 20 + r() * 50, 1.57 + (r() - 0.5) * 0.3, 20, 5.5, '#6b4a30'); });
  at(5, () => { blades(44, 47, 42, 2.6, 0.7, 40, 56); for (let i = 0; i < 26; i++) leaf(16 + r() * 224, 12 + r() * 60, 1.57 + (r() - 0.5) * 0.7, 17, 5, `hsl(${42 + r() * 6},46%,${58 + r() * 14}%)`); });
  at(6, () => { blades(26, 84, 28, 4, 0.3, 80); for (let i = 0; i < 15; i++) { const x = 24 + r() * 208, y = 30 + r() * 130, col = ['#e9e4da', '#d9b13c', '#b4596a', '#8a76b8', '#c93f34'][Math.floor(r() * 5)]; for (let k = 0; k < 6; k++) leaf(x + Math.cos(k) * 6, y + Math.sin(k) * 6, k, 6, 4, col); leaf(x, y, 0, 4, 4, '#e2c24a'); } });
  at(7, () => cluster(420, 9, 5.5, 72));
  at(8, () => { // what is left of a crown in winter
    g.lineCap = 'round';
    const twig = (x: number, y: number, a: number, l: number, w: number) => {
      if (w < 0.9 || l < 7) return;
      const b = a + (r() - 0.5) * 0.35, X = x + Math.cos(b) * l, Y = y + Math.sin(b) * l;
      g.strokeStyle = `hsl(${24 + r() * 10},${12 + r() * 8}%,${30 + r() * 16}%)`;
      g.lineWidth = w;
      g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke();
      const n = r() < 0.45 ? 3 : 2;
      for (let i = 0; i < n; i++) twig(X, Y, b + (i - (n - 1) / 2) * (0.62 + r() * 0.35), l * (0.68 + r() * 0.18), w * 0.74);
    };
    for (let i = 0; i < 6; i++) twig(128, 128, (i / 6) * 6.283 + r() * 0.5, 34, 7.5);
  });
  // colour bleed under transparent texels to keep the mip chain free of dark fringes
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let k = 0; k < 9; k++) {
    let R = 0, G = 0, B = 0, n = 0;
    const X = (k % 4) * CELL, Y = Math.floor(k / 4) * CELL;
    for (let y = 0; y < CELL; y += 2) for (let x = 0; x < CELL; x += 2) { const i = ((Y + y) * c.width + X + x) * 4; if (d[i + 3] > 200) (R += d[i]), (G += d[i + 1]), (B += d[i + 2]), n++; }
    R /= n; G /= n; B /= n;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { const i = ((Y + y) * c.width + X + x) * 4; if (d[i + 3] < 8) (d[i] = R), (d[i + 1] = G), (d[i + 2] = B), (d[i + 3] = 1); }
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.premultiplyAlpha = false;
  return t;
}

/** Tree geometry: cards on ellipsoid shells with outward normals plus a tapered trunk. */
class TreeMaker {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; l: number[] = [];
  private r: () => number;
  constructor(seed: number) { this.r = rng(seed); }
  private cellUV(cell: number, u: number, v: number): [number, number] {
    return [((cell % 4) + 0.01 + u * 0.98) / 4, 1 - (Math.floor(cell / 4) + 0.01 + (1 - v) * 0.98) / 3];
  }
  quad(q: THREE.Vector3[], ns: THREE.Vector3[], cell: number, cs: number[], col: [number, number, number], leaf: number) {
    const U = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(q[i].x, q[i].y, q[i].z);
      this.n.push(ns[i].x, ns[i].y, ns[i].z);
      const [a, b] = this.cellUV(cell, U[i][0], U[i][1]);
      this.uv.push(a, b);
      this.c.push(col[0] * cs[i], col[1] * cs[i], col[2] * cs[i]);
      this.l.push(leaf);
    }
  }
  trunk(h: number, r0: number, r1: number, col: [number, number, number], bx = 0, bz = 0, y0 = 0, tx = bx, tz = bz, seg = 7) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * 6.2832, b = ((i + 1) / seg) * 6.2832, P = (t: number, r: number, k: number) => new THREE.Vector3((k ? tx : bx) + Math.cos(t) * r, k ? y0 + h : y0, (k ? tz : bz) + Math.sin(t) * r), N = (t: number) => new THREE.Vector3(Math.cos(t), 0.1, Math.sin(t));
      this.quad([P(b, r0, 0), P(a, r0, 0), P(a, r1, 1), P(b, r1, 1)], [N(b), N(a), N(a), N(b)], 2, [0.7, 0.7, 0.9, 0.9], col, 0);
    }
  }
  crown(cx: number, cy: number, cz: number, rx: number, ry: number, n: number, size: number, cell: number, col: [number, number, number], leaf: number, shape: (t: number) => number = () => 1) {
    const r = this.r;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, y = 1 - 2 * u, a = i * 2.39996 + r() * 0.5, rad = Math.sqrt(Math.max(0, 1 - y * y)), f = (i % 3 === 0 ? 0.55 : 0.86) + r() * 0.1, sh = shape((y + 1) / 2);
      const d = new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad), C = new THREE.Vector3(cx + d.x * rx * f * sh, cy + d.y * ry * f, cz + d.z * rx * f * sh);
      const ax = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).add(d.clone().multiplyScalar(0.8)).normalize(), t1 = new THREE.Vector3(0, 1, 0).cross(ax).normalize(), t2 = ax.clone().cross(t1), s = size * (0.8 + r() * 0.45);
      const q: THREE.Vector3[] = [], ns: THREE.Vector3[] = [], cs: number[] = [];
      for (const [p1, p2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const P = C.clone().addScaledVector(t1, p1 * s).addScaledVector(t2, p2 * s);
        q.push(P);
        ns.push(new THREE.Vector3((P.x - cx) / rx, (P.y - cy) / ry + 0.35, (P.z - cz) / rx).normalize());
        cs.push(Math.min(1.12, 0.42 + 0.38 * f + 0.34 * ((P.y - cy) / ry + 0.4)));
      }
      this.quad(q, ns, cell, cs, col, leaf);
    }
  }
  geo(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), f = (a: number[], n: number) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', f(this.p, 3));
    g.setAttribute('normal', f(this.n, 3));
    g.setAttribute('uv', f(this.uv, 2));
    g.setAttribute('color', f(this.c, 3));
    g.setAttribute('aLeaf', f(this.l, 1));
    return g;
  }
}

function makeModels(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [], BARK: [number, number, number] = [0.62, 0.56, 0.5];
  const mk = (seed: number, f: (t: TreeMaker) => void) => { const t = new TreeMaker(seed); f(t); out.push(t.geo()); };
  mk(1, (t) => { // oak / lime: broad, several lobes
    t.trunk(5, 0.42, 0.24, BARK);
    for (const [x, z, y] of [[2.4, 0.6, 8], [-2, 1.6, 7.4], [-0.6, -2.4, 7.8]]) t.trunk(y - 3.6, 0.17, 0.06, BARK, 0, 0, 3.6, x, z, 4);
    const c: [number, number, number] = [0.35, 0.38, 0.23];
    t.crown(0, 8.6, 0, 4.4, 4.2, 40, 1.75, 0, c, 1);
    t.crown(2.7, 7.4, 0.8, 2.5, 2.4, 14, 1.4, 0, c, 1);
    t.crown(-2.5, 7.1, 1.7, 2.6, 2.3, 14, 1.4, 0, c, 1);
    t.crown(-0.5, 6.8, -2.8, 2.5, 2.2, 14, 1.4, 0, c, 1);
  });
  mk(2, (t) => { // ash / hornbeam
    t.trunk(9, 0.3, 0.13, [0.72, 0.68, 0.6]);
    const c: [number, number, number] = [0.32, 0.37, 0.24];
    t.crown(0, 10.4, 0, 3.4, 5.4, 46, 1.7, 0, c, 1, (y) => 0.7 + 0.45 * Math.sin(y * 3.1));
    t.crown(1.2, 6.6, -0.8, 2.2, 2.0, 12, 1.3, 0, c, 1);
  });
  mk(3, (t) => { // black pine
    t.trunk(13, 0.32, 0.1, [0.6, 0.46, 0.36]);
    const c: [number, number, number] = [0.34, 0.37, 0.29];
    for (let i = 0; i < 6; i++) t.crown(Math.sin(i * 2) * 0.4, 5.6 + i * 1.65, Math.cos(i * 2) * 0.4, 3.2 - i * 0.42, 1.0, 13 - i, 1.35 - i * 0.09, 1, c, 2);
  });
  mk(4, (t) => { // thuja / spruce
    t.trunk(1, 0.18, 0.16, BARK);
    t.crown(0, 3.7, 0, 1.45, 3.5, 44, 0.85, 1, [0.32, 0.38, 0.28], 2, (y) => 1.5 * (1 - y) + 0.12);
  });
  mk(5, (t) => { // fruit / ornamental
    t.trunk(1.8, 0.15, 0.1, BARK);
    for (const [x, z] of [[0.9, 0.3], [-0.8, 0.5], [0, -0.9]]) t.trunk(1.3, 0.08, 0.04, BARK, 0, 0, 1.6, x, z, 4);
    t.crown(0, 3.1, 0, 2.1, 1.65, 36, 0.92, 7, [0.42, 0.45, 0.28], 1);
  });
  mk(6, (t) => { // bush
    t.crown(0, 0.85, 0, 1.25, 0.95, 26, 0.62, 7, [0.36, 0.39, 0.25], 1);
  });
  mk(7, (t) => { // poplar
    t.trunk(6, 0.4, 0.26, [0.75, 0.72, 0.66]);
    t.crown(0, 11.6, 0, 2.0, 8.2, 62, 1.5, 0, [0.36, 0.41, 0.26], 1, (y) => 0.55 + 0.7 * Math.sin(Math.min(1, y * 1.25) * 2.7));
  });
  const cross = (t: TreeMaker, cell: number, w: number, h: number, n: number, col: [number, number, number], leaf: number, y0 = 0) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI + 0.2, dx = (Math.cos(a) * w) / 2, dz = (Math.sin(a) * w) / 2, u = new THREE.Vector3(0, 1, 0);
      t.quad([new THREE.Vector3(-dx, y0, -dz), new THREE.Vector3(dx, y0, dz), new THREE.Vector3(dx, y0 + h, dz), new THREE.Vector3(-dx, y0 + h, -dz)], [u, u, u, u], cell, [0.7, 0.7, 1.05, 1.05], col, leaf);
    }
  };
  mk(8, (t) => cross(t, 4, 2.4, 2.4, 3, [0.55, 0.54, 0.4], 2));
  mk(9, (t) => {
    t.trunk(1.7, 0.05, 0.05, [0.6, 0.5, 0.4], 0, 0, 0, 0, 0, 4);
    for (const z of [-0.12, 0.12]) {
      const u = new THREE.Vector3(0, 0.6, Math.sign(z)).normalize();
      t.quad([new THREE.Vector3(-1.2, 0.5, z), new THREE.Vector3(1.2, 0.5, z), new THREE.Vector3(1.2, 1.7, z), new THREE.Vector3(-1.2, 1.7, z)], [u, u, u, u], 7, [0.8, 0.8, 1, 1], [0.4, 0.45, 0.27], 1);
    }
  });
  mk(10, (t) => { // robinia: airy, multi-lobed
    t.trunk(6, 0.24, 0.12, [0.55, 0.48, 0.42]);
    const c: [number, number, number] = [0.42, 0.46, 0.3];
    t.crown(1.1, 8.1, 0.4, 2.6, 2.3, 22, 1.25, 7, c, 1);
    t.crown(-1.5, 7.2, -0.6, 2.3, 1.9, 18, 1.2, 7, c, 1);
    t.crown(0.2, 6.0, 1.7, 1.9, 1.5, 12, 1.1, 7, c, 1);
  });
  return out;
}

const SEASON = `
  uniform float uBare, uAutumn, uSnow;
  float hv(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 season(vec3 c, float seed, float decid){
    float l = dot(c, vec3(0.35, 0.55, 0.1));
    vec3 a = mix(vec3(1.35, 0.98, 0.26), vec3(1.42, 0.52, 0.18), fract(seed * 7.3)); a = mix(a, vec3(0.86, 0.62, 0.36), fract(seed * 3.7) * 0.6);
    return mix(c, l * a * 1.12, uAutumn * decid * (0.55 + 0.45 * fract(seed * 5.1)));
  }
  float bayer(vec2 p){ vec2 q = floor(mod(p, 4.0)); float v = mod(q.x * 2.0 + q.y * 3.0 + q.x * q.y * 2.0, 4.0) * 4.0 + mod(q.x + q.y * 2.0, 4.0); return (v + 0.5) / 16.0; }
`;

interface Tile { x0: number; z0: number; n: number; d: Float32Array; buckets: number[][]; mesh: THREE.Mesh | null }
const ST = 8; // x, y, z, kind, scale, rot, tint, seed

export class Vegetation implements TileListener {
  group = new THREE.Group();
  private tiles = new Map<string, Tile>();
  private models = makeModels();
  private near: THREE.InstancedMesh[] = [];
  private atlas = leafAtlas();
  private bbMat!: THREE.MeshLambertMaterial;
  private bbGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  private last = new THREE.Vector3(1e9, 0, 0);
  private dirty = true;
  /** true hides vegetation in places cleared by landmarks */
  clearings: [number, number, number][] = [];
  density = 1;
  grassOn = true;

  constructor(private map: MapData, private idx: WorldIndex, surf: Surfaces, renderer: THREE.WebGLRenderer) {
    this.makeNearMaterial();
    this.makeImpostors(renderer);
    this.makeGrass();
    const v = map.f.viaduct.decks;
    for (const d of v) for (const p of d) this.clearings.push([p[0] / 10, p[1] / 10, 9]);
    this.clearings.push([462, 2706, 12], [2233, 1612, 20], [515, 2534, 14], [690, 275, 14], [1742, 869, 5], [2154, -1414, 6], [637, 2341, 9]);
    surf.dynamic.push((x, z, r, o) => this.colliders(x, z, r, o));
  }

  // ---------------------------------------------------------------- materials
  private makeNearMaterial() {
    const m = new THREE.MeshLambertMaterial({ map: this.atlas, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
    const dm = new THREE.MeshDepthMaterial({ map: this.atlas, alphaTest: 0.42, side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking });
    const head = `attribute float aLeaf; attribute vec2 iTint; uniform float uTime, uWind, uNear; varying float vLeaf; varying vec2 vTint; varying float vFade;\n`;
    const body = `#include <begin_vertex>
      vLeaf = aLeaf; vTint = iTint;
      vec4 w0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      { float ph = uTime * 1.7 + w0.x * 0.13 + w0.z * 0.17; float k = uWind * smoothstep(0.5, 9.0, position.y) * 0.32;
        transformed.x += (sin(ph) + 0.35 * sin(ph * 2.7)) * k; transformed.z += cos(ph * 0.8) * k * 0.6;
        transformed += step(0.5, aLeaf) * normal * sin(uTime * 4.0 + position.x * 3.0 + position.y * 2.3) * 0.045 * uWind; }
      vFade = smoothstep(uNear - 9.0, uNear, distance(cameraPosition.xz, w0.xz));`;
    const frag = (s: string, col: boolean) => (SEASON + 'varying float vLeaf; varying vec2 vTint; varying float vFade;\n' + s)
      .replace('#include <alphatest_fragment>', `if (vLeaf > 0.5 && vLeaf < 1.5 && uBare > 0.5) diffuseColor.a = 1.0;
        #include <alphatest_fragment>
        if (vLeaf > 0.5 && vLeaf < 1.5) {
          if (uBare > 0.5) { vec4 tw = texture2D(map, (vec2(0.0, 0.0) + fract(vMapUv * vec2(4.0, 3.0))) / vec2(4.0, 3.0)); if (tw.a < 0.4) discard; diffuseColor.rgb = tw.rgb * ${col ? '(0.75 + 1.3 * vColor.g)' : '1.0'}; }
          else if (hv(floor(vMapUv * 260.0)) < uBare) discard;
        }
        ${col ? 'if (vFade > 0.001 && bayer(gl_FragCoord.xy) < vFade) discard;\n if (vLeaf > 0.5) { if (vLeaf > 1.5 || uBare < 0.5) diffuseColor.rgb = season(diffuseColor.rgb * vTint.x, vTint.y, step(vLeaf, 1.5)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), uSnow * 0.45 * hv(floor(vMapUv * 90.0))); }' : ''}`);
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, vegUniforms);
      sh.vertexShader = head + sh.vertexShader.replace('#include <begin_vertex>', body);
      sh.fragmentShader = frag(sh.fragmentShader, true).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (vLeaf > 0.5) normal = normalize(vNormal);');
    };
    dm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, vegUniforms);
      sh.vertexShader = head + sh.vertexShader.replace('#include <begin_vertex>', body);
      sh.fragmentShader = frag(sh.fragmentShader, false);
    };
    this.models.forEach((g, i) => {
      const cap = i === K.reed || i === K.vine ? 900 : i === K.bush ? 420 : 520, im = new THREE.InstancedMesh(g, m, cap);
      g.setAttribute('iTint', new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2));
      im.customDepthMaterial = dm;
      im.castShadow = i !== K.reed;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.count = 0;
      this.near.push(im);
      this.group.add(im);
    });
  }

  /** Renders every tree model once into an atlas; the distant billboards therefore match the 3D trees. */
  private makeImpostors(r: THREE.WebGLRenderer) {
    const S = 256, n = KINDS.length, cols = 4, rows = Math.ceil(n / cols), rt = new THREE.WebGLRenderTarget(S * cols, S * rows * 2, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 4 });
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-0.5, 0.5, 1, 0, -40, 40);
    const mat = new THREE.MeshBasicMaterial({ map: this.atlas, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide });
    const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), ac = r.autoClear, tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt);
    r.setClearColor(new THREE.Color(0), 0);
    r.clear();
    r.autoClear = false;
    const bare = (g: THREE.BufferGeometry) => { // the same crown with twigs instead of leaves
      const b = g.clone(), uv = b.attributes.uv, c = b.attributes.color, l = b.attributes.aLeaf;
      for (let i = 0; i < l.count; i++) if (l.getX(i) === 1) { const f = 0.75 + 1.3 * c.getY(i); uv.setXY(i, ((uv.getX(i) * 4) % 1) / 4, ((uv.getY(i) * 3) % 1) / 3); c.setXYZ(i, f, f, f); }
      return b;
    };
    [...this.models, ...this.models.map(bare)].forEach((g, j) => {
      const i = j % n, i0 = Math.floor(i / cols) + (j >= n ? rows : 0), k = KINDS[i], m = new THREE.Mesh(g, mat);
      scene.add(m);
      cam.left = -k.w / 2;
      cam.right = k.w / 2;
      cam.top = k.h * 1.02;
      cam.bottom = 0;
      cam.updateProjectionMatrix();
      rt.viewport.set((i % cols) * S, i0 * S, S, S);
      rt.scissor.copy(rt.viewport);
      rt.scissorTest = true;
      r.setRenderTarget(rt);
      r.render(scene, cam);
      scene.remove(m);
      if (j >= n) g.dispose();
    });
    r.setRenderTarget(null);
    r.setClearColor(cc, ca);
    r.autoClear = ac;
    r.toneMapping = tm;
    mat.dispose();
    const m = (this.bbMat = new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.35 }));
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, vegUniforms);
      sh.vertexShader = `attribute vec4 iPos; attribute vec4 iInf; uniform float uNear, uTime, uWind, uBare; varying vec3 vInf; varying float vFade;\n` + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `
          vec3 wc = (modelMatrix * vec4(iPos.xyz, 1.0)).xyz; vec2 tc = cameraPosition.xz - wc.xz; float dc = length(tc); tc /= max(dc, 0.001);
          vec3 rgt = vec3(tc.y, 0.0, -tc.x);
          vec3 objectNormal = normalize(rgt * position.x * 1.3 + vec3(0.0, 0.35 + position.y * 0.75, 0.0) + vec3(tc.x, 0.0, tc.y) * 0.55);`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = iPos.xyz + rgt * position.x * iInf.x + vec3(0.0, position.y * iInf.y, 0.0);
          transformed.xz += rgt.xz * sin(uTime * 1.6 + wc.x * 0.13) * uWind * position.y * 0.25;
          vFade = smoothstep(uNear - 9.0, uNear, dc); vInf = vec3(iInf.w, iPos.w, iInf.z);
          if (dc < uNear - 9.5) transformed = vec3(0.0, -1e5, 0.0);`)
        .replace('#include <uv_vertex>', `float ki = floor(iInf.z + 0.5); vMapUv = (vec2(mod(ki, ${cols}.0), floor(ki / ${cols}.0) + (uBare > 0.5 ? ${rows}.0 : 0.0)) + vec2(0.004) + uv * 0.992) / vec2(${cols}.0, ${rows * 2}.0);`);
      sh.fragmentShader = SEASON + 'varying vec3 vInf; varying float vFade;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', `
          float isL = smoothstep(-0.002, 0.008, diffuseColor.g - diffuseColor.r), kd = floor(vInf.z + 0.5), dec = kd == 2.0 || kd == 3.0 || kd == 7.0 ? 0.0 : 1.0;
          diffuseColor.rgb /= max(diffuseColor.a, 0.08); diffuseColor.a = clamp((diffuseColor.a - (dec > 0.5 && uBare > 0.5 ? 0.24 : 0.35)) * 2.2 + 0.5, 0.0, 1.0);
          if (uBare < 0.5 && dec > 0.5 && isL > 0.5 && hv(floor(vMapUv * 700.0)) < uBare) discard;
          #include <alphatest_fragment>
          if (vFade < 0.999 && bayer(gl_FragCoord.xy) >= vFade) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, season(diffuseColor.rgb * vInf.x, vInf.y, dec), isL);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), uSnow * 0.4 * hv(floor(vMapUv * 300.0)));`);
    };
  }

  // ---------------------------------------------------------------- deterministic planting
  private spotCells: Set<number> | null = null;
  /** true on marked parking spaces, which stay free of plants */
  private spotted(x: number, z: number) {
    const key = (i: number, j: number) => (i + 5000) * 20000 + j + 5000;
    if (!this.spotCells) {
      this.spotCells = new Set();
      for (const s of this.map.f.spots) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) this.spotCells.add(key(Math.floor(s[0] / 20) + i, Math.floor(s[1] / 20) + j));
    }
    return this.spotCells.has(key(Math.floor(x / 2), Math.floor(z / 2)));
  }
  onTile(x0: number, z0: number, size: number, key: string) {
    const M = this.map, out: number[] = [], rd = Cover.road, near = (x: number, z: number) => {
      for (let a = -5; a <= 5; a += 5) for (let b = -5; b <= 5; b += 5) { const c = M.coverAt(x + a, z + b); if (c >= rd) return true; }
      return false;
    };
    const put = (x: number, z: number, k: number, s: number, gapR: number, gapB: number, seed: number, exact = false) => {
      if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) return;
      for (const c of this.clearings) if ((x - c[0]) ** 2 + (z - c[1]) ** 2 < c[2] * c[2]) return;
      if (this.spotted(x, z)) return;
      if (!exact && near(x, z) && (this.idx.roadGap(x, z, gapR + 0.5) < gapR || this.idx.buildingGap(x, z, gapB + 0.5) < gapB)) return;
      out.push(x, M.height(x, z), z, k, s, seed * 6.283, 0.82 + 0.36 * hash2(seed * 1e6, 3), seed);
    };
    const step = 5.6, I0 = Math.floor(x0 / step), I1 = Math.ceil((x0 + size) / step), J0 = Math.floor(z0 / step), J1 = Math.ceil((z0 + size) / step);
    for (let i = I0; i <= I1; i++)
      for (let j = J0; j <= J1; j++) {
        const h = hash2(i, j, 1), h2 = hash2(i, j, 2), h3 = hash2(i, j, 3), x = (i + 0.15 + h * 0.7) * step, z = (j + 0.15 + h2 * 0.7) * step, c = M.coverAt(x, z), s = 0.72 + 0.5 * hash2(i, j, 4), q = hash2(i, j, 5);
        // slow noise decides which species dominates a stand
        const nz = Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2) * Math.cos(z * 0.009 - x * 0.003);
        switch (c) {
          case Cover.forest: if (h3 < 0.9 * this.density + 0.05) put(x, z, nz > 0.62 ? (q < 0.85 ? K.pine : K.ash) : q < 0.42 ? K.oak : q < 0.72 ? K.ash : q < 0.86 ? K.robinia : q < 0.95 ? K.bush : K.pine, q < 0.95 && q >= 0.86 && nz <= 0.62 ? s * 1.2 : s * 0.92, 1.0, 3.5, h3); break;
          case Cover.scrub: if (h3 < 0.44) put(x, z, q < 0.72 ? K.bush : q < 0.9 ? K.robinia : K.oak, q < 0.72 ? s * 1.25 : s * 0.62, 1.2, 3, h3); break;
          case Cover.garden: case Cover.allotments: if (h3 < 0.2) put(x, z, q < 0.42 ? K.fruit : q < 0.7 ? K.bush : q < 0.82 ? K.thuja : q < 0.9 ? K.ash : q < 0.96 ? K.oak : K.pine, q < 0.42 ? s : q < 0.7 ? s * 0.8 : q < 0.82 ? s * 0.8 : s * 0.6, 2.2, 2.6, h3); break;
          case Cover.orchard: break;
          case Cover.park: if (h3 < 0.12) put(x, z, q < 0.45 ? K.oak : q < 0.7 ? K.ash : q < 0.85 ? K.bush : K.pine, s * 0.85, 2.5, 4, h3); break;
          case Cover.cemetery: if (h3 < 0.16) put(x, z, q < 0.7 ? K.thuja : K.ash, s * 0.8, 1.8, 4, h3); break;
          case Cover.open: case Cover.meadow: if (h3 < (nz > 0.3 ? 0.05 : 0.018)) put(x, z, q < 0.55 ? K.bush : q < 0.8 ? K.robinia : K.oak, s * 0.9, 2.5, 4, h3); break;
          case Cover.industrial: if (h3 < 0.05) put(x, z, q < 0.5 ? K.ash : K.bush, s * 0.7, 3, 4, h3); break;
          case Cover.wetland: if (h3 < 0.75) { put(x, z, K.reed, s * 1.15, 1, 2, h3); put(x + 2.4, z + 1.7, K.reed, s, 1, 2, q); } break;
          case Cover.rock: if (h3 < 0.12) put(x, z, K.bush, s * 0.7, 1.5, 3, h3); break;
        }
        // reeds on lake shores
        if (c === Cover.water && h3 < 0.5) { if ([[7, 0], [-7, 0], [0, 7], [0, -7]].some(([a, b]) => { const cc = M.coverAt(x + a, z + b); return cc !== Cover.water && cc < rd; })) for (let k = 0; k < 2; k++) out.push(x + k * 1.9, M.height(x + k * 1.9, z), z + k, K.reed, s * 1.2, h * 6, 0.9, h2); }
      }
    const rows = (cover: number, sx: number, sz: number, k: number, sc: number) => {
      for (let i = Math.floor(x0 / sx); i <= (x0 + size) / sx; i++) for (let j = Math.floor(z0 / sz); j <= (z0 + size) / sz; j++) {
        const x = i * sx, z = j * sz;
        if (M.coverAt(x, z) !== cover) continue;
        const h = hash2(i, j, 9);
        if (h < 0.93) { put(x, z, k, sc * (0.85 + h * 0.3), 2, 3, h); if (k === K.vine) out.length && (out[out.length - 3] = 0); }
      }
    };
    rows(Cover.orchard, 5.5, 5, K.fruit, 0.95);
    rows(Cover.vineyard, 2.4, 3.6, K.vine, 1);
    for (const t of this.map.f.trees) {
      const x = t[0] / 10, z = t[1] / 10;
      if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
      const h = hash2(t[0], t[1]);
      put(x, z, t[2] ? K.pine : h < 0.4 ? K.oak : h < 0.75 ? K.ash : h < 0.85 ? K.poplar : K.fruit, 0.6 + 0.45 * hash2(t[1], t[0]), 0, 0, h, true);
    }
    const n = out.length / ST, d = new Float32Array(out), buckets: number[][] = Array.from({ length: 400 }, () => []);
    let mesh: THREE.Mesh | null = null;
    if (n) {
      const g = new THREE.InstancedBufferGeometry(), a = new Float32Array(n * 4), b = new Float32Array(n * 4);
      let lo = 1e9, hi = -1e9;
      for (let i = 0; i < n; i++) {
        const o = i * ST, k = KINDS[d[o + 3]], s = d[o + 4];
        a.set([d[o] - x0, d[o + 1] - 0.12, d[o + 2] - z0, d[o + 7]], i * 4);
        b.set([k.w * s, k.h * 1.02 * s, d[o + 3], d[o + 6]], i * 4);
        lo = Math.min(lo, d[o + 1]);
        hi = Math.max(hi, d[o + 1] + k.h * s);
        buckets[Math.min(19, ((d[o] - x0) / 16) | 0) * 20 + Math.min(19, ((d[o + 2] - z0) / 16) | 0)].push(i);
      }
      g.index = this.bbGeo.index;
      g.setAttribute('position', this.bbGeo.attributes.position);
      g.setAttribute('normal', this.bbGeo.attributes.normal);
      g.setAttribute('uv', this.bbGeo.attributes.uv);
      g.setAttribute('iPos', new THREE.InstancedBufferAttribute(a, 4));
      g.setAttribute('iInf', new THREE.InstancedBufferAttribute(b, 4));
      g.instanceCount = n;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * 0.72, (hi - lo) / 2 + 5));
      mesh = new THREE.Mesh(g, this.bbMat);
      mesh.position.set(x0, 0, z0);
      mesh.receiveShadow = false;
      this.group.add(mesh);
    }
    this.tiles.set(key, { x0, z0, n, d, buckets, mesh });
    this.dirty = true;
  }
  offTile(key: string) {
    const t = this.tiles.get(key);
    if (t?.mesh) {
      this.group.remove(t.mesh);
      const g = t.mesh.geometry;
      g.setIndex(null);
      for (const k of ['position', 'normal', 'uv']) g.deleteAttribute(k);
      g.dispose();
    }
    this.tiles.delete(key);
  }
  /** Re-plants everything after a density change. */
  replant() {
    const l = [...this.tiles.entries()].map(([k, t]) => [k, t.x0, t.z0] as const);
    for (const [k, x, z] of l) { this.offTile(k); this.onTile(x, z, 320, k); }
  }

  private each(x: number, z: number, r: number, f: (d: Float32Array, o: number) => void) {
    for (const t of this.tiles.values()) {
      if (x + r < t.x0 || z + r < t.z0 || x - r > t.x0 + 320 || z - r > t.z0 + 320) continue;
      const i0 = Math.max(0, ((x - r - t.x0) / 16) | 0), i1 = Math.min(19, ((x + r - t.x0) / 16) | 0), j0 = Math.max(0, ((z - r - t.z0) / 16) | 0), j1 = Math.min(19, ((z + r - t.z0) / 16) | 0);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const k of t.buckets[i * 20 + j]) f(t.d, k * ST);
    }
  }
  private colliders(x: number, z: number, r: number, out: Collider[]) {
    this.each(x, z, r + 0.5, (d, o) => {
      const k = KINDS[d[o + 3]];
      if (!k.trunk) return;
      const q = k.trunk * d[o + 4];
      if ((d[o] - x) ** 2 + (d[o + 2] - z) ** 2 < (r + q) ** 2) out.push({ k: 0, x: d[o], z: d[o + 2], r: q, y0: d[o + 1] - 1, y1: d[o + 1] + 4 });
    });
  }
  /** Does a tree crown or trunk stand between a point and a target? (direction is a unit vector) */
  hides(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number): boolean {
    let hit = false;
    for (let s = 0; s < len && !hit; s += 32) {
      const m = Math.min(16, (len - s) / 2), cx = x + dx * (s + m), cz = z + dz * (s + m);
      this.each(cx, cz, m + 6, (d, o) => {
        if (hit) return;
        const k = KINDS[d[o + 3]], q = d[o + 4], h = k.h * q;
        if (h < 1.6) return;
        const r = k.w * q * 0.36, t = Math.max(0, Math.min(len, (d[o] - x) * dx + (d[o + 2] - z) * dz)), px = x + dx * t - d[o], pz = z + dz * t - d[o + 2], py = (y + dy * t - d[o + 1]) / h, l = Math.hypot(px, pz);
        if (py > 1 || py < -0.1) return;
        const crown = py > 0.28 ? r * Math.sqrt(Math.max(0, 1 - ((py - 0.62) / 0.4) ** 2)) : k.trunk ? k.trunk * q : r * 0.8;
        if (l < crown) hit = true;
      });
    }
    return hit;
  }
  /** Used by the camera: 0..1 how much foliage surrounds a point (ambience, shade). */
  shade(x: number, z: number): number {
    let n = 0;
    this.each(x, z, 9, (d, o) => { if (KINDS[d[o + 3]].h > 7) n++; });
    return smooth(0, 7, n);
  }

  refresh() { this.dirty = true; }
  update(p: THREE.Vector3, dt: number, wind: number) {
    vegUniforms.uTime.value += dt * (0.6 + wind);
    vegUniforms.uWind.value = 0.15 + wind;
    if (this.dirty || Math.hypot(p.x - this.last.x, p.z - this.last.z) > 5) {
      this.dirty = false;
      this.last.copy(p);
      const cnt = this.near.map(() => 0), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), R = vegUniforms.uNear.value + 7;
      this.each(p.x, p.z, R, (d, o) => {
        if ((d[o] - p.x) ** 2 + (d[o + 2] - p.z) ** 2 > R * R) return;
        const k = d[o + 3], im = this.near[k], i = cnt[k];
        if (i >= im.instanceMatrix.count) return;
        cnt[k]++;
        const s = d[o + 4];
        m.compose(P.set(d[o], d[o + 1] - 0.1, d[o + 2]), q.setFromAxisAngle(up, k === K.vine ? 0 : d[o + 5]), S.set(s, s, s));
        im.setMatrixAt(i, m);
        (im.geometry.attributes.iTint as THREE.BufferAttribute).setXY(i, d[o + 6], d[o + 7]);
      });
      this.near.forEach((im, k) => {
        im.count = cnt[k];
        im.visible = cnt[k] > 0;
        im.instanceMatrix.clearUpdateRanges();
        im.instanceMatrix.addUpdateRange(0, cnt[k] * 16);
        im.instanceMatrix.needsUpdate = true;
        im.geometry.attributes.iTint.needsUpdate = true;
      });
    }
    this.updateGrass(p);
  }

  // ---------------------------------------------------------------- grass and crops around the player
  private grass!: THREE.Mesh;
  private blocks = new Map<string, Float32Array>();
  private gAt = '';
  private makeGrass() {
    const t = new TreeMaker(77);
    for (let i = 0; i < 2; i++) {
      const a = i * 1.57, dx = Math.cos(a) * 0.5, dz = Math.sin(a) * 0.5, u = new THREE.Vector3(0, 1, 0);
      t.quad([new THREE.Vector3(-dx, 0, -dz), new THREE.Vector3(dx, 0, dz), new THREE.Vector3(dx, 1, dz), new THREE.Vector3(-dx, 1, -dz)], [u, u, u, u], 0, [0.72, 0.72, 1.12, 1.12], [1, 1, 1], 1);
    }
    const src = t.geo(), g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, src.attributes[k]);
    const cap = 5200;
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iInf', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    const m = new THREE.MeshLambertMaterial({ map: this.atlas, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, vegUniforms);
      sh.vertexShader = 'attribute vec4 iPos, iInf; uniform float uTime, uWind; varying vec3 vC;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `
          float fs = 1.0 - smoothstep(20.0, 29.0, distance(cameraPosition.xz, iPos.xz)); float ca = cos(iPos.x * 7.0), sa = sin(iPos.x * 7.0);
          float cl = floor(iPos.w), hh = fract(iPos.w) * 4.0 * fs;
          vec3 transformed = vec3((position.x * ca - position.z * sa) * (0.45 + hh * 0.55), position.y * hh, (position.x * sa + position.z * ca) * (0.45 + hh * 0.55));
          transformed.x += sin(uTime * 2.2 + iPos.x * 0.6 + iPos.z * 0.3) * uWind * 0.16 * position.y * hh; transformed += iPos.xyz; vC = iInf.rgb;`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nfloat ci = floor(iPos.w); vMapUv += vec2(mod(ci, 4.0) / 4.0, -floor(ci / 4.0) * 0.5);');
      sh.fragmentShader = SEASON + 'varying vec3 vC;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ndiffuseColor.rgb *= vC; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), uSnow * 0.75);')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    this.grass = new THREE.Mesh(g, m);
    this.grass.frustumCulled = false;
    this.grass.receiveShadow = true;
    this.group.add(this.grass);
  }
  private grassBlock(bi: number, bj: number): Float32Array {
    const key = `${bi}:${bj}`, o = this.blocks.get(key);
    if (o) return o;
    const a: number[] = [], S = 8, N = 8, M = this.map;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const gx = bi * N + i, gz = bj * N + j, h = hash2(gx, gz, 11), h2 = hash2(gx, gz, 12), x = bi * S + ((i + h) * S) / N, z = bj * S + ((j + h2) * S) / N, c = M.coverAt(x, z), q = hash2(gx, gz, 13);
      let p = 0, hh = 0.32, cell = 3;
      if (c === Cover.meadow || c === Cover.open || c === Cover.wetland || c === Cover.orchard) (p = 0.95), (hh = 0.34 + q * 0.3), (cell = q < 0.1 ? 6 : 3);
      else if (c === Cover.garden || c === Cover.park || c === Cover.cemetery || c === Cover.allotments) (p = 0.6), (hh = 0.13 + q * 0.12), (cell = q < 0.05 ? 6 : 3);
      else if (c === Cover.forest || c === Cover.scrub) (p = 0.5), (hh = 0.22 + q * 0.3);
      else if (c === Cover.farmland) (p = 1), (hh = 0.62 + q * 0.2), (cell = 5);
      else if (c === Cover.vineyard) (p = 0.4), (hh = 0.2);
      if (c === Cover.farmland && hash2(Math.floor(x / 190), Math.floor(z / 170), 5) < 0.5) p = 0; // ploughed fields stay bare
      if (hash2(gx, gz, 14) > p || this.idx.roadGap(x, z, 0.6) < 0.35 || this.idx.buildingGap(x, z, 0.5) < 0.3) continue;
      const v = COVER_RGB[c], k = (0.8 + 0.45 * hash2(gx, gz, 15)) / 105, w = cell === 5 ? 1 : 0;
      a.push(x, M.height(x, z) - 0.03, z, cell + Math.min(0.99, hh / 4), w ? 1.1 : v[0] * k * 1.05, w ? 1.05 : v[1] * k, w ? 0.95 : v[2] * k * 1.05, 0);
    }
    const f = new Float32Array(a);
    if (this.blocks.size > 260) this.blocks.delete(this.blocks.keys().next().value!);
    this.blocks.set(key, f);
    return f;
  }
  private updateGrass(p: THREE.Vector3) {
    this.grass.visible = this.grassOn;
    if (!this.grassOn) return;
    const bi = Math.floor(p.x / 8), bj = Math.floor(p.z / 8), k = `${bi}:${bj}`;
    if (k === this.gAt) return;
    this.gAt = k;
    const g = this.grass.geometry as THREE.InstancedBufferGeometry, A = g.attributes.iPos as THREE.BufferAttribute, B = g.attributes.iInf as THREE.BufferAttribute;
    let n = 0;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      if (i * i + j * j > 18) continue;
      const f = this.grassBlock(bi + i, bj + j);
      for (let o = 0; o < f.length && n < A.count; o += 8, n++) A.setXYZW(n, f[o], f[o + 1], f[o + 2], f[o + 3]), B.setXYZW(n, f[o + 4], f[o + 5], f[o + 6], 0);
    }
    g.instanceCount = n;
    A.needsUpdate = B.needsUpdate = true;
  }
}
