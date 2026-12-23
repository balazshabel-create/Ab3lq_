import * as THREE from 'three';
import { hash2, pick, rng } from '../core/math';
import type { Building, MapData } from './mapdata';
import type { Surfaces } from './surfaces';

/** Facade tiles (one bay x one floor). Alpha: 1 = tinted plaster, ~0.5 = untinted frame, 0 = glass. */
const T = { plain: 0, win: 1, shut: 2, wide: 3, door: 4, shop: 5, panel: 6, strip: 7, ornate: 8, arch: 9, glass: 10, balcony: 11, garage: 12, wood: 13, stone: 14, small: 15 };
const TS = 256;

function facadeArray(): THREE.DataArrayTexture {
  const data = new Uint8Array(TS * TS * 4 * 16), c = document.createElement('canvas');
  c.width = c.height = TS;
  const g = c.getContext('2d', { willReadFrequently: true })!, a = document.createElement('canvas');
  a.width = a.height = TS;
  const m = a.getContext('2d', { willReadFrequently: true })!;
  const r = rng(12);
  const start = (base = '#e9e6e0') => {
    g.fillStyle = base;
    g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 2600; i++) (g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(60,50,40,.05)'), g.fillRect(r() * TS, r() * TS, 2 + r() * 5, 2 + r() * 5);
    m.fillStyle = '#fff';
    m.fillRect(0, 0, TS, TS);
  };
  const frame = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); m.fillStyle = '#808080'; m.fillRect(x, y, w, h); };
  const glass = (x: number, y: number, w: number, h: number, curtain = true) => {
    const q = g.createLinearGradient(x, y, x + w * 0.4, y + h);
    q.addColorStop(0, '#5c7284');
    q.addColorStop(0.5, '#33424f');
    q.addColorStop(1, '#1f2a33');
    g.fillStyle = q;
    g.fillRect(x, y, w, h);
    if (curtain) (g.fillStyle = 'rgba(225,220,210,.32)'), g.fillRect(x, y, w * 0.24, h), g.fillRect(x + w * 0.76, y, w * 0.24, h);
    g.fillStyle = 'rgba(0,0,0,.4)';
    g.fillRect(x, y, w, 5);
    g.fillRect(x, y, 3, h);
    m.fillStyle = '#000';
    m.fillRect(x, y, w, h);
  };
  const shade = (x: number, y: number, w: number, h: number) => { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x, y, w, h); };
  const window = (x: number, y: number, w: number, h: number, n: number, col = '#f1efe9') => {
    shade(x - 5, y - 5, w + 10, h + 12);
    frame(x - 4, y - 4, w + 8, h + 8, col);
    const pw = (w - (n - 1) * 5) / n;
    for (let i = 0; i < n; i++) glass(x + i * (pw + 5) + 3, y + 3, pw - 6, h - 6);
    frame(x - 9, y + h + 4, w + 18, 7, '#cfcac0');
    shade(x - 9, y + h + 11, w + 18, 4);
  };
  const tiles: (() => void)[] = [];
  tiles[T.plain] = () => start();
  tiles[T.win] = () => { start(); window(80, 78, 96, 112, 2); };
  tiles[T.shut] = () => {
    start();
    window(80, 78, 96, 112, 2);
    frame(80, 78, 96, 58, '#d9d4c8');
    for (let y = 80; y < 136; y += 7) (g.fillStyle = 'rgba(0,0,0,.16)'), g.fillRect(80, y, 96, 1.5);
  };
  tiles[T.wide] = () => { start(); window(44, 74, 168, 118, 3); };
  tiles[T.door] = () => {
    start();
    shade(72, 40, 112, 216);
    frame(76, 44, 104, 212, '#ece8df');
    frame(84, 52, 88, 204, '#6d4a30');
    g.fillStyle = 'rgba(0,0,0,.22)';
    for (const [x, y, w, h] of [[92, 150, 32, 88], [132, 150, 32, 88]]) g.fillRect(x, y, w, h);
    glass(94, 64, 28, 70, false);
    glass(134, 64, 28, 70, false);
    g.fillStyle = '#d8c48a';
    g.fillRect(160, 158, 7, 14);
    m.fillStyle = '#808080';
    m.fillRect(160, 158, 7, 14);
  };
  tiles[T.shop] = () => {
    start();
    frame(6, 34, 244, 34, '#3c4a56');
    frame(8, 70, 240, 180, '#2d3338');
    glass(16, 78, 108, 150, false);
    glass(132, 78, 108, 150, false);
    for (let i = 0; i < 16; i++) (g.fillStyle = `hsla(${r() * 360},45%,60%,.5)`), g.fillRect(20 + r() * 206, 170 + r() * 44, 7 + r() * 12, 12 + r() * 14);
  };
  tiles[T.panel] = () => {
    start('#dcdde0');
    for (let x = 0; x < TS; x += 16) (g.fillStyle = 'rgba(0,0,0,.13)'), g.fillRect(x, 0, 4, TS), (g.fillStyle = 'rgba(255,255,255,.28)'), g.fillRect(x + 6, 0, 3, TS);
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.fillRect(0, 0, TS, 3);
  };
  tiles[T.strip] = () => {
    tiles[T.panel]();
    frame(0, 92, 256, 66, '#5a626a');
    for (let i = 0; i < 4; i++) glass(4 + i * 64, 98, 56, 54, false);
  };
  tiles[T.ornate] = () => {
    start();
    frame(66, 44, 124, 176, '#f7f4ec');
    shade(66, 212, 124, 8);
    frame(58, 30, 140, 16, '#fbf8f0');
    shade(58, 46, 140, 5);
    frame(82, 62, 92, 146, '#e9e5da');
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) glass(87 + i * 43, 68 + j * 47, 38, 41, j > 0);
    frame(58, 216, 140, 9, '#f2eee4');
  };
  tiles[T.arch] = () => {
    start();
    const arch = (q: CanvasRenderingContext2D, k: number) => { q.beginPath(); q.moveTo(88 - k, 236 + k); q.lineTo(88 - k, 96); q.arc(128, 96, 40 + k, Math.PI, 0); q.lineTo(168 + k, 236 + k); q.closePath(); q.fill(); };
    g.fillStyle = '#f5f1e6';
    m.fillStyle = '#808080';
    arch(g, 12);
    arch(m, 12);
    g.fillStyle = '#2c3a4a';
    m.fillStyle = '#000';
    arch(g, 0);
    arch(m, 0);
    g.strokeStyle = '#8d8676';
    g.lineWidth = 3;
    for (let y = 80; y < 236; y += 26) (g.beginPath(), g.moveTo(88, y), g.lineTo(168, y), g.stroke());
    g.beginPath();
    g.moveTo(128, 56);
    g.lineTo(128, 236);
    g.stroke();
  };
  tiles[T.glass] = () => {
    start('#c9ccd0');
    frame(0, 0, 256, 256, '#6d757c');
    for (let i = 0; i < 2; i++) (glass(5 + i * 127, 6, 119, 176, false), frame(5 + i * 127, 190, 119, 60, '#98a2aa'));
  };
  tiles[T.balcony] = () => {
    start();
    window(62, 58, 132, 180, 3);
    frame(30, 150, 196, 6, '#74797c');
    for (let x = 32; x < 226; x += 13) frame(x, 150, 3, 92, '#7c8184');
    frame(24, 240, 208, 14, '#c8c3b9');
  };
  tiles[T.garage] = () => {
    start();
    frame(18, 50, 220, 206, '#d9d6cd');
    for (let y = 56; y < 250; y += 34) (g.fillStyle = 'rgba(0,0,0,.18)'), g.fillRect(20, y, 216, 3), (g.fillStyle = 'rgba(255,255,255,.3)'), g.fillRect(20, y + 4, 216, 2);
  };
  tiles[T.wood] = () => {
    start('#c9a77c');
    for (let x = 0; x < TS; x += 21) (g.fillStyle = `rgba(60,35,15,${0.1 + r() * 0.16})`), g.fillRect(x, 0, 21, TS), (g.fillStyle = 'rgba(30,18,8,.5)'), g.fillRect(x, 0, 2, TS);
  };
  tiles[T.stone] = () => {
    start('#b9ad98');
    for (let y = 0; y < TS; y += 32) for (let x = (y / 32) % 2 ? -28 : 0; x < TS; x += 56) (g.fillStyle = `rgba(${r() > 0.5 ? '90,75,55' : '240,230,205'},${r() * 0.3})`), g.fillRect(x, y, 56, 32), (g.strokeStyle = 'rgba(70,58,44,.55)'), (g.lineWidth = 2.5), g.strokeRect(x, y, 56, 32);
  };
  tiles[T.small] = () => { start(); window(100, 84, 56, 62, 1); };
  for (let k = 0; k < 16; k++) {
    tiles[k]();
    const d = g.getImageData(0, 0, TS, TS).data, q = m.getImageData(0, 0, TS, TS).data;
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const s = ((TS - 1 - y) * TS + x) * 4, o = k * TS * TS * 4 + (y * TS + x) * 4; // flip so that v points up
      data[o] = d[s];
      data[o + 1] = d[s + 1];
      data[o + 2] = d[s + 2];
      data[o + 3] = q[s];
    }
  }
  const t = new THREE.DataArrayTexture(data, TS, TS, 16);
  t.format = THREE.RGBAFormat;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function roofTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!, r = rng(5);
  g.fillStyle = '#d8d0c8';
  g.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 8; i++) {
      const v = 185 + r() * 60, x = i * 32, y = j * 32;
      g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.94})`;
      g.fillRect(x, y, 32, 32);
      const q = g.createLinearGradient(x, 0, x + 32, 0);
      q.addColorStop(0, 'rgba(0,0,0,.42)');
      q.addColorStop(0.3, 'rgba(255,255,255,.12)');
      q.addColorStop(0.8, 'rgba(0,0,0,.02)');
      q.addColorStop(1, 'rgba(0,0,0,.35)');
      g.fillStyle = q;
      g.fillRect(x, y, 32, 32);
      g.fillStyle = 'rgba(0,0,0,.42)';
      g.fillRect(x, y + 28, 32, 4);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const WALLS = [0xf3ead2, 0xf6f1e6, 0xf0dcae, 0xe9c98e, 0xf2e2c6, 0xefd3bd, 0xdfe3d0, 0xe6e6e4, 0xf7f3ea, 0xead7b4, 0xd9c7a6, 0xe8b98c, 0xc9d3cf];
const MODERN = [0xf4f3f0, 0xe4e2de, 0xd8d3ca, 0xbfc2c4, 0xf0ece2];
const ROOFS = [0xa8512f, 0x9a4a30, 0xb25d38, 0x8c4632, 0xa35a3c, 0x7a4636, 0x5b4a44, 0x4c4d52, 0x8d3e2a];
const IND = [0xc8ccd0, 0x9fb0bd, 0xdfe1e2, 0x8e9aa3, 0xb7bcae, 0x6f8799];

class Geo {
  p: number[] = []; n: number[] = []; c: number[] = []; uv: number[] = []; i: number[] = []; s: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], col: THREE.Color, uv: number[], st?: number[]) {
    const k = this.p.length / 3, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    (nx /= l), (ny /= l), (nz /= l);
    this.p.push(...a, ...b, ...c, ...d);
    for (let q = 0; q < 4; q++) this.n.push(nx, ny, nz), this.c.push(col.r, col.g, col.b), st && this.s.push(...st);
    this.uv.push(...uv);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a: number[], b: number[], c: number[], col: THREE.Color, uv: number[], st?: number[]) {
    const k = this.p.length / 3, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    (nx /= l), (ny /= l), (nz /= l);
    this.p.push(...a, ...b, ...c);
    for (let q = 0; q < 3; q++) this.n.push(nx, ny, nz), this.c.push(col.r, col.g, col.b), st && this.s.push(...st);
    this.uv.push(...uv);
    this.i.push(k, k + 1, k + 2);
  }
  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.s.length) g.setAttribute('aStyle', new THREE.Float32BufferAttribute(this.s, 4));
    g.setIndex(this.i);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }
}

/** All buildings, merged into 640 m blocks: textured procedural facades + pitched roofs from real footprints. */
export class Buildings {
  group = new THREE.Group();
  wallMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshStandardMaterial;
  flatMat: THREE.MeshLambertMaterial;
  u = { uTiles: { value: null as THREE.Texture | null }, uNight: { value: 0 }, uHour: { value: 12 }, uSnow: { value: 0 }, uWet: { value: 0 } };
  /** wall tint per building, reused by interiors and doors */
  tint: number[] = [];
  /** buildings drawn by the landmark builder instead */
  skip = new Set<number>();

  constructor(private map: MapData, private surf: Surfaces) {
    this.u.uTiles.value = facadeArray();
    this.wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, side: THREE.FrontSide });
    this.wallMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = 'attribute vec4 aStyle; flat varying vec4 vS; varying vec2 vM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aStyle; vM = uv;')
        .replace('#include <uv_vertex>', '');
      sh.fragmentShader = `flat varying vec4 vS; varying vec2 vM; uniform mediump sampler2DArray uTiles; uniform float uNight, uHour, uWet;
        float hsh(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        ` + sh.fragmentShader.replace('#include <map_fragment>', `
        // vS = (style, wall length, floor height, seed)
        float st = floor(vS.x + 0.5), len = vS.y, fh = vS.z, lay = 0.0, fl = floor(max(vM.y - 0.35, 0.0) / fh);
        float bw = st < 1.5 ? 3.1 : st < 2.5 ? 3.4 : st < 3.5 ? 4.0 : st < 4.5 ? 6.0 : st < 5.5 ? 3.3 : st < 6.5 ? 4.6 : 3.2;
        float n = max(1.0, floor(len / bw)), w = len / n, bi = floor(vM.x / w);
        vec2 t = vec2(fract(vM.x / w), clamp((vM.y - 0.35 - fl * fh) / fh, 0.002, 0.998));
        t.x = (t.x - 0.5) * w / min(w, bw * 1.12) + 0.5; bool inB = t.x > 0.0 && t.x < 1.0 && vM.y > 0.35;
        float h = hsh(vec3(vS.w, bi, fl));
        if (st < 0.5) lay = 0.0;
        else if (st < 1.5) lay = len < 2.3 ? 0.0 : h < 0.40 ? 1.0 : h < 0.58 ? 2.0 : h < 0.70 ? 3.0 : h < 0.80 ? 15.0 : 0.0;
        else if (st < 2.5) lay = len < 2.3 ? 0.0 : h < 0.45 ? 11.0 : h < 0.75 ? 1.0 : 2.0;
        else if (st < 3.5) lay = fl < 0.5 ? 5.0 : h < 0.7 ? 1.0 : 3.0;
        else if (st < 4.5) lay = fl > 0.5 ? (h < 0.7 ? 7.0 : 6.0) : h < 0.12 ? 12.0 : 6.0;
        else if (st < 5.5) lay = len < 2.4 ? 0.0 : 8.0;
        else if (st < 6.5) lay = len < 2.6 ? 0.0 : 9.0;
        else if (st < 7.5) lay = 13.0;
        else if (st < 8.5) lay = 14.0;
        else if (st < 9.5) lay = 10.0;
        else if (st < 10.5) { lay = 4.0; t = vec2(vM.x / len, vM.y / fh); inB = true; }
        else if (st < 11.5) { lay = 12.0; t = vec2(vM.x / len, vM.y / fh); inB = true; }
        else lay = len < 2.4 ? 0.0 : h < 0.85 ? 3.0 : 1.0;
        if (!inB) lay = st > 6.5 && st < 8.5 || (st > 3.5 && st < 4.5) ? lay : 0.0;
        vec2 dx = dFdx(vM) / vec2(w, fh), dy = dFdy(vM) / vec2(w, fh);
        vec4 tx = textureGrad(uTiles, vec3(t, lay), dx, dy);
        float glassA = 1.0 - smoothstep(0.1, 0.38, tx.a), tintA = smoothstep(0.62, 0.92, tx.a);
        vec3 wc = mix(tx.rgb, tx.rgb * diffuseColor.rgb, tintA);
        float pl = smoothstep(0.42, 0.36, vM.y); wc = mix(wc, vec3(0.36, 0.34, 0.31) * (0.6 + tx.g * 0.5), pl * step(st, 6.4));
        wc *= mix(0.8, 1.0, smoothstep(0.0, 1.6, vM.y)) * (0.95 + 0.1 * hsh(vec3(floor(vM * 0.7), vS.w)));
        diffuseColor.rgb = wc * (1.0 - 0.18 * uWet);
        float lateK = uHour > 12.0 ? smoothstep(24.5, 19.5, uHour) : smoothstep(4.5, 6.5, uHour) * 0.8;
        float lit = glassA * uNight * step(hsh(vec3(bi + 7.0, fl, vS.w * 3.1)), (st > 3.5 && st < 4.5 ? 0.25 : st > 2.5 && st < 3.5 && fl < 0.5 ? 0.9 : 0.12 + 0.5 * lateK));
        `)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.12, glassA);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = glassA * 0.55;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += lit * mix(vec3(1.0, 0.66, 0.32), vec3(0.8, 0.88, 1.0), step(0.86, hsh(vec3(bi, fl, vS.w)))) * (0.55 + 0.5 * tx.b);');
    };
    this.roofMat = new THREE.MeshStandardMaterial({ map: roofTexture(), vertexColors: true, roughness: 0.86, side: THREE.DoubleSide });
    this.flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const mt of [this.roofMat, this.flatMat])
      mt.onBeforeCompile = (sh) => {
        sh.uniforms.uSnow = this.u.uSnow;
        sh.uniforms.uWet = this.u.uWet;
        sh.vertexShader = 'varying float vUp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = abs(normal.y);');
        sh.fragmentShader = 'varying float vUp; uniform float uSnow, uWet;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.25 * uWet), vec3(0.84, 0.87, 0.92), uSnow * smoothstep(0.2, 0.6, vUp) * 0.95);');
      };
  }

  styleOf(b: Building): number {
    switch (b.type) {
      case 'house': return hash2(b.id, 3) < 0.12 && b.levels > 1 ? 12 : 1;
      case 'apartments': return 2;
      case 'commercial': return 3;
      case 'industrial': return 4;
      case 'castle': return 5;
      case 'church': case 'chapel': return 6;
      case 'shed': return hash2(b.id, 5) < 0.5 ? 7 : 0;
      case 'ruins': return 8;
      case 'school': case 'public': return b.levels > 1 ? 12 : 1;
      case 'greenhouse': return 9;
      default: return 0;
    }
  }

  build(progress?: (f: number) => void) {
    const cell = 640, groups = new Map<string, { w: Geo; r: Geo; f: Geo }>();
    const col = new THREE.Color(), rc = new THREE.Color(), tmp = new THREE.Color();
    this.map.buildings.forEach((b, bi) => {
      const r = rng(b.id * 7919 + 13);
      const modern = b.levels > 1 && r() < 0.45;
      col.setHex(b.type === 'castle' ? 0xf0d08a : b.type === 'church' || b.type === 'chapel' ? 0xf7f2e4 : b.type === 'industrial' ? pick(r, IND) : b.type === 'commercial' ? pick(r, MODERN) : b.type === 'greenhouse' ? 0xcfe0e0 : modern ? pick(r, MODERN) : pick(r, WALLS));
      if (b.type === 'shed') col.multiplyScalar(0.8);
      this.tint[b.id] = col.getHex();
      if (this.skip.has(b.id)) return;
      const key = `${Math.floor(b.cx / cell)}:${Math.floor(b.cz / cell)}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { w: new Geo(), r: new Geo(), f: new Geo() }));
      rc.setHex(b.type === 'castle' || b.type === 'church' ? 0x9a4e34 : modern && r() < 0.6 ? pick(r, [0x4c4d52, 0x5b4a44, 0x43464a]) : pick(r, ROOFS));
      this.one(b, g, col, rc, tmp, r);
      if (progress && bi % 1500 === 0) progress(bi / this.map.buildings.length);
    });
    for (const g of groups.values()) for (const [q, m] of [[g.w, this.wallMat], [g.r, this.roofMat], [g.f, this.flatMat]] as [Geo, THREE.Material][]) { const o = q.mesh(m); if (o) this.group.add(o); }
  }

  private one(b: Building, g: { w: Geo; r: Geo; f: Geo }, col: THREE.Color, rc: THREE.Color, tmp: THREE.Color, r: () => number) {
    const p = b.poly, n = p.length / 2, y0 = b.base - 1.6, seed = (b.id * 0.6180339) % 1, style = this.styleOf(b), flat = b.roof === 0 || !b.rects.length;
    const fh = { commercial: 3.6, industrial: 4.2, church: b.height - 0.5, chapel: b.height - 0.4, castle: 4.3, school: 3.6, public: 3.7, shed: 2.3, garage: 2.6 }[b.type] ?? 2.95;
    const top = b.base + b.height + (flat && b.area > 60 ? 0.55 : 0);
    if (b.type === 'roof') { // free standing canopy (petrol station, bus shelter)
      const y = b.base + 4.4;
      this.cap(p, y, g.f, tmp.setHex(0xe8e8e8), 0.35);
      for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 4))) this.box(g.f, p[i * 2] * 0.85 + b.cx * 0.15, b.base - 0.5, p[i * 2 + 1] * 0.85 + b.cz * 0.15, 0.24, y - b.base + 0.5, 0.24, 0, tmp.setHex(0xb0b4b8)), this.surf.addCircle(p[i * 2] * 0.85 + b.cx * 0.15, p[i * 2 + 1] * 0.85 + b.cz * 0.15, 0.2, b.base - 1, y);
      return;
    }
    if (b.type === 'tank') {
      const R = Math.sqrt(b.area / Math.PI), N = 20, h = 7;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * 6.2832, c = ((i + 1) / N) * 6.2832, P = (t: number, y: number) => [b.cx + Math.cos(t) * R, y, b.cz + Math.sin(t) * R];
        g.f.quad(P(c, y0), P(a, y0), P(a, b.base + h), P(c, b.base + h), tmp.setHex(0xdfe2e4), [0, 0, 1, 0, 1, 1, 0, 1]);
        g.f.tri(P(c, b.base + h), P(a, b.base + h), [b.cx, b.base + h + 0.8, b.cz], tmp, [0, 0, 1, 0, 1, 1]);
      }
      this.surf.addCircle(b.cx, b.cz, R, y0, b.base + h);
      return;
    }
    // walls: exterior ring is stored clockwise in (x, z)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const v0 = y0 - b.base, v1 = top - b.base;
      g.w.quad([ax, y0, az], [bx, y0, bz], [bx, top, bz], [ax, top, az], col, [0, v0, L, v0, L, v1, 0, v1], [style, L, fh, seed + i * 0.137]);
      this.surf.addSeg(ax, az, bx, bz, y0, top, 0.06);
    }
    if (flat) {
      this.cap(p, top - 0.5 * (b.area > 60 ? 1 : 0), g.f, tmp.setHex(b.type === 'industrial' ? 0xb9bcbd : 0x8f8c86), 0);
      if (b.area > 60) for (let i = 0; i < n; i++) { // inner side of the parapet
        const j = (i + 1) % n;
        g.f.quad([p[j * 2], top - 0.5, p[j * 2 + 1]], [p[i * 2], top - 0.5, p[i * 2 + 1]], [p[i * 2], top, p[i * 2 + 1]], [p[j * 2], top, p[j * 2 + 1]], tmp, [0, 0, 1, 0, 1, 1, 0, 1]);
      }
      if (b.area > 500) { // roof units
        const k = Math.min(10, Math.floor(b.area / 450));
        for (let i = 0; i < k; i++) { const t = r(), q = Math.floor(r() * n), s = 0.25 + r() * 0.4; this.box(g.f, b.cx + (p[q * 2] - b.cx) * s, top - 0.5, b.cz + (p[q * 2 + 1] - b.cz) * s, 1.6 + t * 2, 0.9 + t, 1.6 + r() * 2, 0, tmp.setHex(0xcfd2d3)); }
      }
    } else b.rects.forEach((q, i) => this.roof(b, q, i, g, col, rc, seed));
    this.front(b, g, r, tmp);
  }

  private roof(b: Building, q: { x: number; z: number; w: number; d: number }, i: number, g: { w: Geo; r: Geo; f: Geo }, col: THREE.Color, rc: THREE.Color, seed: number) {
    const ca = Math.cos(b.roofAngle), sa = Math.sin(b.roofAngle), alongX = q.w >= q.d;
    const L = (alongX ? q.w : q.d) / 2, S = (alongX ? q.d : q.w) / 2, ov = b.type === 'shed' || b.type === 'garage' ? 0.2 : b.type === 'castle' ? 0.6 : 0.42;
    const W = (l: number, y: number, s: number): number[] => { const x = alongX ? l : s, z = alongX ? s : -l; return [q.x + x * ca - z * sa, y, q.z + x * sa + z * ca]; };
    const ye = b.base + b.height + (i ? -0.02 * i : 0), pitch = b.type === 'shed' || b.type === 'garage' ? 0.42 : b.type === 'church' ? 1.05 : b.type === 'castle' ? 0.72 : 0.68 + ((seed * 7) % 1) * 0.2;
    let rise = S * Math.tan(pitch);
    if (rise > 6.5) rise = 6.5;
    const k = rise / S, drop = ov * k, U = 1 / 2.2;
    if (b.roof === 4) {
      const hi = Math.min(1.2, S * 0.5), e = (s: number) => ye + hi * ((s / S + 1) / 2);
      g.r.quad(W(-L - ov, e(-S - ov), -S - ov), W(-L - ov, e(S + ov), S + ov), W(L + ov, e(S + ov), S + ov), W(L + ov, e(-S - ov), -S - ov), rc, [0, 0, 0, S * 2 * U, L * 2 * U, S * 2 * U, L * 2 * U, 0]);
      g.w.quad(W(-L, ye, S), W(L, ye, S), W(L, ye + hi, S), W(-L, ye + hi, S), col, [0, 1, L * 2, 1, L * 2, 2, 0, 2], [0, 9, 3, seed]);
      for (const s of [-1, 1]) g.w.tri(s > 0 ? W(L, ye, S) : W(-L, ye, -S), s > 0 ? W(L, ye, -S) : W(-L, ye, S), W(s * L, ye + hi, S), col, [0, 1, 1, 1, 1, 2], [0, 9, 3, seed]);
      return;
    }
    const hip = b.roof === 2 ? Math.min(L, S) : b.roof === 3 ? S * 0.45 : 0, hy = b.roof === 3 ? ye + rise * 0.55 : ye;
    const slope = Math.hypot(S + ov, rise + drop) * U;
    for (const s of [-1, 1]) {
      // main slopes
      const a = W(-L - ov, ye - drop, s * (S + ov)), c = W(L + ov, ye - drop, s * (S + ov)), rl = b.roof === 1 ? L + ov : L - hip, r1 = W(-rl, ye + rise, 0), r2 = W(rl, ye + rise, 0);
      if (b.roof === 3) {
        const f = 0.55, m1 = W(-L - ov, ye + rise * f, s * S * (1 - f)), m2 = W(L + ov, ye + rise * f, s * S * (1 - f)), sl = slope * 0.6;
        const uv1 = [0, 0, (L + ov) * 2 * U, 0, (L + ov) * 2 * U, sl, 0, sl], uv2 = [0, sl, (L + ov) * 2 * U, sl, (L + ov + rl) * U, slope, (L + ov - rl) * U, slope];
        s > 0 ? (g.r.quad(a, c, m2, m1, rc, uv1), g.r.quad(m1, m2, r2, r1, rc, uv2)) : (g.r.quad(c, a, m1, m2, rc, uv1), g.r.quad(m2, m1, r1, r2, rc, uv2));
        const e = s * (L + ov);
        s > 0 ? g.r.tri(W(e, hy, S * 0.45), W(e, hy, -S * 0.45), r2, rc, [0, 0, S * 0.9 * U, 0, S * 0.45 * U, 1]) : g.r.tri(W(e, hy, -S * 0.45), W(e, hy, S * 0.45), r1, rc, [0, 0, S * 0.9 * U, 0, S * 0.45 * U, 1]);
      } else {
        const uv = [0, 0, (L + ov) * 2 * U, 0, (L + ov + rl) * U, slope, (L + ov - rl) * U, slope];
        s > 0 ? g.r.quad(a, c, r2, r1, rc, uv) : g.r.quad(c, a, r1, r2, rc, uv);
      }
      if (b.roof === 2) {
        const e = s * (L + ov), sl = Math.hypot(hip + ov, rise + drop) * U;
        s > 0 ? g.r.tri(W(e, ye - drop, S + ov), W(e, ye - drop, -S - ov), r2, rc, [0, 0, (S + ov) * 2 * U, 0, (S + ov) * U, sl]) : g.r.tri(W(e, ye - drop, -S - ov), W(e, ye - drop, S + ov), r1, rc, [0, 0, (S + ov) * 2 * U, 0, (S + ov) * U, sl]);
      } else {
        // gable walls (with a small attic window through style 0/1 mix)
        const t = b.roof === 3 ? 0.55 : 1, e = s * (L - 0.01), A = W(e, ye, s * S), B2 = W(e, ye, -s * S), C = W(e, ye + rise * t, -s * S * (1 - t)), D = W(e, ye + rise * t, s * S * (1 - t));
        const st = [0, 9, 3, seed];
        if (t < 1) g.w.quad(A, B2, C, D, col, [0, 1, S * 2, 1, S * 2 * 0.72, 2, S * 0.56, 2], st);
        else g.w.tri(A, B2, W(e, ye + rise, 0), col, [0, 1, S * 2, 1, S, 1 + rise], st);
      }
    }
    // chimney
    if (i === 0 && (b.type === 'house' || b.type === 'apartments' || b.type === 'castle') && rise > 1.2) {
      const [cx, , cz] = W(L * (seed * 1.2 - 0.6), 0, S * 0.22);
      this.box(g.f, cx, ye + rise * 0.55, cz, 0.55, rise * 0.45 + 0.75, 0.55, b.roofAngle, new THREE.Color(seed > 0.5 ? 0x9c5a44 : 0xcfc8ba));
    }
  }

  /** Front door with steps, garage doors on some houses. */
  private front(b: Building, g: { w: Geo; r: Geo; f: Geo }, r: () => number, tmp: THREE.Color) {
    if (['shed', 'garage', 'greenhouse', 'ruins', 'church', 'castle'].includes(b.type)) return;
    const nx = Math.sin(b.doorA), nz = Math.cos(b.doorA), tx = nz, tz = -nx, big = b.type !== 'house' && b.type !== 'apartments';
    const w = big ? 1.9 : 1.15, h = big ? 2.5 : 2.2, y = b.base + 0.12, o = 0.05;
    const P = (s: number, yy: number, d: number) => [b.doorX + tx * s + nx * d, yy, b.doorZ + tz * s + nz * d];
    g.w.quad(P(-w / 2, y, o), P(w / 2, y, o), P(w / 2, y + h, o), P(-w / 2, y + h, o), tmp.setHex(0xffffff), [0, 0, w, 0, w, h, 0, h], [10, w, h, r()]);
    this.box(g.f, b.doorX + nx * 0.6, b.base - 1.2, b.doorZ + nz * 0.6, w + 0.6, 1.3, 1.1, -b.doorA, tmp.setHex(0xb0aaa0));
    if (r() < 0.6 && !big) this.box(g.f, b.doorX + nx * 0.6, y + h + 0.12, b.doorZ + nz * 0.6, w + 0.7, 0.1, 1.2, -b.doorA, tmp.setHex(r() < 0.5 ? 0x7a4636 : 0x55585c));
  }

  private box(g: Geo, x: number, y: number, z: number, sx: number, sy: number, sz: number, ang: number, col: THREE.Color) {
    const c = Math.cos(ang), s = Math.sin(ang), P = (a: number, b: number, d: number) => [x + a * sx * 0.5 * c - d * sz * 0.5 * s, y + b * sy, z + a * sx * 0.5 * s + d * sz * 0.5 * c], uv = [0, 0, 1, 0, 1, 1, 0, 1];
    g.quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), col, uv);
    g.quad(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), col, uv);
    g.quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), col, uv);
    g.quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), col, uv);
    g.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), col, uv);
  }
  private cap(p: Float32Array, y: number, g: Geo, col: THREE.Color, th: number) {
    const ct: THREE.Vector2[] = [];
    for (let i = 0; i < p.length; i += 2) ct.push(new THREE.Vector2(p[i], p[i + 1]));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ct, [])) {
      const A = ct[a], B = ct[b], C = ct[c], up = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y) > 0;
      const q = up ? [A, B, C] : [A, C, B];
      g.tri([q[0].x, y, q[0].y], [q[1].x, y, q[1].y], [q[2].x, y, q[2].y], col, [0, 0, 1, 0, 1, 1]);
      if (th) g.tri([q[0].x, y - th, q[0].y], [q[2].x, y - th, q[2].y], [q[1].x, y - th, q[1].y], col, [0, 0, 1, 0, 1, 1]);
    }
    if (th) for (let i = 0, n = ct.length; i < n; i++) { const a = ct[i], b = ct[(i + 1) % n]; g.quad([a.x, y - th, a.y], [b.x, y - th, b.y], [b.x, y, b.y], [a.x, y, a.y], col, [0, 0, 1, 0, 1, 1, 0, 1]); }
  }
}
