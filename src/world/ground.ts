import * as THREE from 'three';
import { hash2, rng } from '../core/math';
import { COVER_RGB, Cover } from './cover';
import { EF, type MapData, RC } from './mapdata';
import type { WorldIndex } from './index';

/** Global ground uniforms (season / weather) shared by all terrain materials. */
export const groundUniforms = {
  uSnow: { value: 0 }, uWet: { value: 0 }, uAutumn: { value: 0 }, uDry: { value: 0 }, uDetail: { value: null as THREE.Texture | null },
};

const css = (c: ArrayLike<number>, k = 1) => `rgb(${(c[0] * k) | 0},${(c[1] * k) | 0},${(c[2] * k) | 0})`;

/** Tileable value-noise RGBA detail texture: R grass, G gravel, B asphalt speckle, A soft clouds. */
export function makeDetailTexture(size = 512): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  const noise = (seed: number, cells: number) => {
    const g = new Float32Array(cells * cells);
    const r = rng(seed);
    for (let i = 0; i < g.length; i++) g[i] = r();
    return (x: number, y: number) => {
      const u = (x / size) * cells, v = (y / size) * cells, i = Math.floor(u), j = Math.floor(v);
      let fu = u - i, fv = v - j;
      fu = fu * fu * (3 - 2 * fu);
      fv = fv * fv * (3 - 2 * fv);
      const at = (a: number, b: number) => g[(b % cells) * cells + (a % cells)];
      return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
    };
  };
  const a = [noise(1, 8), noise(2, 32), noise(3, 128), noise(4, 256), noise(5, 5), noise(6, 13), noise(7, 64)];
  const r = rng(9);
  for (let y = 0, p = 0; y < size; y++)
    for (let x = 0; x < size; x++, p += 4) {
      const f = a[3](x, y), m = a[2](x, y), l = a[1](x, y);
      d[p] = 255 * Math.min(1, 0.2 * a[0](x, y) + 0.25 * l + 0.35 * m + 0.35 * f * f + 0.05);
      const peb = a[6](x, y);
      d[p + 1] = 255 * Math.min(1, 0.25 * l + 0.45 * (peb > 0.62 ? 1 : peb) + 0.3 * f);
      d[p + 2] = 255 * (0.35 + 0.3 * r() + 0.2 * m + 0.15 * l);
      d[p + 3] = 255 * (0.6 * a[4](x, y) + 0.4 * a[5](x, y));
    }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const PAVED = '#6b6b6e', ASPHALT = '#58585c', WALK = '#9b978d';

/** Paints ground albedo from vector + land cover data, for the whole map or for one chunk. */
export class GroundPainter {
  /** land cover with roads/buildings replaced by their surroundings, coloured, 1 px per cell */
  private base: HTMLCanvasElement;
  private nearBase: HTMLCanvasElement;
  constructor(private map: MapData, private idx: WorldIndex) {
    const M = map.meta, w = M.nx - 1, h = M.nz - 1, cov = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) cov[j * w + i] = map.cover[j * M.nx + i];
    const hole = (c: number) => c >= Cover.road && c !== Cover.plaza;
    for (let pass = 0; pass < 6; pass++) {
      const src = cov.slice();
      for (let j = 1; j < h - 1; j++)
        for (let i = 1; i < w - 1; i++) {
          const k = j * w + i;
          if (!hole(src[k])) continue;
          for (const o of [1, -1, w, -w, w + 1, w - 1, -w + 1, -w - 1]) if (!hole(src[k + o])) { cov[k] = src[k + o]; break; }
        }
    }
    const paint = (near: boolean) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d')!, im = g.createImageData(w, h);
      const far = COVER_RGB.map((x) => x.slice());
      far[Cover.forest] = [52, 66, 34];
      far[Cover.scrub] = [72, 84, 46];
      far[Cover.garden] = [84, 98, 55];
      const nr = COVER_RGB.map((x) => x.slice());
      nr[Cover.forest] = [82, 74, 48];
      const T = near ? nr : far;
      for (let j = 0, p = 0; j < h; j++)
        for (let i = 0; i < w; i++, p += 4) {
          const cl = cov[j * w + i], q = T[cl];
          let k = 0.94 + 0.12 * hash2(i, j, 3), r = q[0], gg = q[1], b = q[2];
          if (cl === Cover.farmland || cl === Cover.open) {
            // patchwork of fields: warped blocks pick stubble, green crop or ploughed soil
            const wx = i + 9 * Math.sin(j * 0.021) + 4 * Math.sin(j * 0.09), wz = j + 7 * Math.sin(i * 0.017), f = hash2(Math.floor(wx / 58), Math.floor(wz / 34), 7);
            if (f < 0.3) (r = 98), (gg = 112), (b = 56);
            else if (f < 0.46) (r = 112), (gg = 92), (b = 68);
            else if (f < 0.62) (r = 158), (gg = 140), (b = 90);
            k *= 0.97 + 0.06 * Math.sin((wx * 0.9 + wz * 0.3) * 1.3);
          }
          im.data[p] = r * k;
          im.data[p + 1] = gg * k;
          im.data[p + 2] = b * k;
          im.data[p + 3] = 255;
        }
      g.putImageData(im, 0, 0);
      return c;
    };
    this.base = paint(false);
    this.nearBase = paint(true);
  }

  /** Whole world, 1 px per 5 m cell. */
  worldTexture(): THREE.CanvasTexture {
    const M = this.map.meta, c = document.createElement('canvas');
    c.width = M.nx - 1;
    c.height = M.nz - 1;
    this.paint(c.getContext('2d')!, M.x0, M.z0, M.w, c.width, false);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.flipY = false;
    return t;
  }
  chunkTexture(x0: number, z0: number, size: number, res: number, old?: THREE.CanvasTexture): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = res;
    this.paint(c.getContext('2d')!, x0, z0, size, res, true);
    old?.dispose();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.flipY = false;
    // free the backing canvas once it lives on the GPU
    t.onUpdate = () => { c.width = c.height = 1; t.onUpdate = null; };
    return t;
  }

  private paint(g: CanvasRenderingContext2D, x0: number, z0: number, size: number, resW: number, near: boolean) {
    const M = this.map.meta, s = resW / size, H = g.canvas.height;
    g.imageSmoothingEnabled = true;
    const src = near ? this.nearBase : this.base;
    const m = near ? 2 : 0; // margin cells so that smoothing matches across chunk borders
    g.drawImage(src, (x0 - M.x0) / M.cell - m, (z0 - M.z0) / M.cell - m, size / M.cell + 2 * m, H / s / M.cell + 2 * m, -m * M.cell * s, -m * M.cell * s, resW + 2 * m * M.cell * s, H + 2 * m * M.cell * s);
    const X = (x: number) => (x - x0) * s, Z = (z: number) => (z - z0) * s;
    const inside = (p: ArrayLike<number>, k: number) => {
      for (let i = 0; i < p.length; i += 2) if (p[i] / k > x0 - 40 && p[i] / k < x0 + size + 40 && p[i + 1] / k > z0 - 40 && p[i + 1] / k < z0 + H / s + 40) return true;
      return false;
    };
    const poly = (p: ArrayLike<number>, k: number) => {
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i] / k), Z(p[i + 1] / k)) : g.moveTo(X(p[i] / k), Z(p[i + 1] / k));
      g.closePath();
    };
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const a of this.map.f.areas) {
      const p = a[4];
      if (!inside(p, 10)) continue;
      poly(p, 10);
      if (a[0] === 2) (g.fillStyle = PAVED), g.fill();
      else if (a[0] === 4) {
        g.fillStyle = '#b3a795';
        g.fill();
        if (near) this.pavers(g, p, X, Z, s);
      } else if (a[0] === 3) (g.fillStyle = '#b79a6b'), g.fill(), near && ((g.strokeStyle = '#7d6a4c'), (g.lineWidth = 0.4 * s), g.stroke());
      else if (a[0] === 1 || a[0] === 8) this.pitch(g, a, X, Z, s, near);
    }
    const ids = near ? this.idx.edges.query(x0 - 6, z0 - 6, x0 + size + 6, z0 + size + 6).slice() : this.map.edges.map((e) => e.id);
    const E = ids.map((i) => this.map.edges[i]).filter((e) => !(e.flags & (EF.bridge | EF.tunnel)));
    const line = (p: Float32Array, w: number, off = 0) => {
      g.lineWidth = Math.max(near ? 1 : 0.8, w * s);
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        let ox = 0, oz = 0;
        if (off) {
          const a = Math.max(0, i - 2), b = Math.min(p.length - 2, i + 2), dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], l = Math.hypot(dx, dz) || 1;
          (ox = (-dz / l) * off), (oz = (dx / l) * off);
        }
        i ? g.lineTo(X(p[i] + ox), Z(p[i + 1] + oz)) : g.moveTo(X(p[i] + ox), Z(p[i + 1] + oz));
      }
      g.stroke();
    };
    // 1. dirt
    for (const e of E) {
      if (e.cls === RC.rail) {
        g.strokeStyle = near ? '#857b70' : '#7a7269';
        line(e.pts, 4.4);
      } else if (e.flags & EF.unpaved || e.cls === RC.path) {
        const wide = e.width > 2.2;
        if (near) (g.strokeStyle = 'rgba(158,138,104,.45)'), line(e.pts, e.width + 0.9);
        g.strokeStyle = e.cls <= RC.service ? '#a3947a' : '#a18c68';
        g.globalAlpha = near ? 0.9 : 0.55;
        line(e.pts, e.width);
        g.globalAlpha = 1;
        if (near && wide && e.cls === RC.track) (g.strokeStyle = 'rgba(112,124,66,.75)'), line(e.pts, 0.75);
      }
    }
    if (!near) {
      g.strokeStyle = '#8f8d88';
    } else {
      // 2. sidewalks in built-up streets
      g.strokeStyle = WALK;
      for (const e of E) if (e.cls >= RC.primary && e.cls <= RC.living && !(e.flags & EF.unpaved) && this.builtUp(e.pts)) line(e.pts, e.width + 3.4);
      g.strokeStyle = 'rgba(90,96,60,.55)';
      for (const e of E) if (e.cls >= RC.primary && e.cls <= RC.service && !(e.flags & EF.unpaved)) line(e.pts, e.width + 1);
    }
    // 3. pavement
    for (const pass of [0, 1])
      for (const e of E) {
        if (e.cls === RC.rail || e.flags & EF.unpaved || e.cls === RC.path || (e.cls >= RC.cycleway ? 0 : 1) !== pass) continue;
        g.strokeStyle = e.cls === RC.cycleway ? '#77696a' : e.cls >= RC.pedestrian ? '#a49d91' : e.cls >= RC.service ? PAVED : near ? ASPHALT : '#7b7b80';
        line(e.pts, e.width + (near ? 0.3 : 1));
      }
    if (near) {
      g.strokeStyle = 'rgba(235,235,230,.85)';
      for (const sp of this.map.f.spots) {
        const x = sp[0] / 10, z = sp[1] / 10;
        if (x < x0 - 4 || z < z0 - 4 || x > x0 + size + 4 || z > z0 + size + 4 || !this.onParking(x, z)) continue;
        const a = (sp[2] * Math.PI) / 180, dx = Math.sin(a), dz = Math.cos(a), nx = dz, nz = -dx;
        g.lineWidth = 0.12 * s;
        for (const k of [-1.34, 1.34]) {
          g.beginPath();
          g.moveTo(X(x + nx * k - dx * 2.4), Z(z + nz * k - dz * 2.4));
          g.lineTo(X(x + nx * k + dx * 2.4), Z(z + nz * k + dz * 2.4));
          g.stroke();
        }
      }
    }
  }
  private onParking(x: number, z: number) {
    const c = this.map.coverAt(x, z);
    return c === Cover.parking || c === Cover.road || c === Cover.industrial;
  }
  builtUp(p: ArrayLike<number>): boolean {
    let k = 0;
    const m = (p.length >> 2) << 1;
    for (const i of [0, m, p.length - 2])
      for (const [dx, dz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) {
        const c = this.map.coverAt(p[i] + dx, p[i + 1] + dz);
        if (c === Cover.garden || c === Cover.building || c === Cover.parking || c === Cover.plaza) k++;
      }
    return k >= 5;
  }
  private pavers(g: CanvasRenderingContext2D, p: number[], X: (v: number) => number, Z: (v: number) => number, s: number) {
    g.save();
    g.clip();
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let i = 0; i < p.length; i += 2) (a = Math.min(a, p[i] / 10)), (c = Math.max(c, p[i] / 10)), (b = Math.min(b, p[i + 1] / 10)), (d = Math.max(d, p[i + 1] / 10));
    for (let x = Math.floor(a); x < c; x += 1)
      for (let z = Math.floor(b); z < d; z += 1) {
        const h = hash2(x, z);
        g.fillStyle = `rgba(${h > 0.5 ? '90,70,60' : '235,225,210'},${0.05 + h * 0.14})`;
        g.fillRect(X(x), Z(z), s * 0.94, s * 0.94);
      }
    g.restore();
  }
  private pitch(g: CanvasRenderingContext2D, a: [number, string, string, string, number[]], X: (v: number) => number, Z: (v: number) => number, s: number, near: boolean) {
    const surf = a[2], sport = a[1];
    const col = surf === 'sand' || sport === 'equestrian' ? [190, 170, 126] : surf === 'clay' ? [176, 100, 70] : surf === 'tartan' ? [150, 74, 60] : sport === 'tennis' ? [66, 112, 92] : surf === 'artificial_turf' ? [70, 128, 62] : sport === 'soccer' || surf === 'grass' ? [88, 136, 60] : a[0] === 8 ? [146, 84, 66] : [120, 124, 112];
    if (a[0] === 8) {
      g.strokeStyle = css(col);
      g.lineWidth = 3 * s;
      g.stroke();
      return;
    }
    g.fillStyle = css(col);
    g.fill();
    const f = a[4];
    if (!near || f.length !== 8 || !(sport === 'soccer' || sport === 'tennis' || sport === '')) return;
    const P = (u: number, v: number): [number, number] => {
      const q = (k: number) => (f[k] * (1 - u) + f[k + 2] * u) * (1 - v) + (f[6 + (k % 2)] * (1 - u) + f[4 + (k % 2)] * u) * v;
      return [X(q(0) / 10), Z(q(1) / 10)];
    };
    const L0 = Math.hypot(f[2] - f[0], f[3] - f[1]) / 10, L1 = Math.hypot(f[6] - f[0], f[7] - f[1]) / 10, long = L0 >= L1;
    const Q = (u: number, v: number) => (long ? P(u, v) : P(v, u));
    const L = Math.max(L0, L1), W = Math.min(L0, L1), mu = 1.2 / L, mv = 1.2 / W;
    const path = (pts: [number, number][], close = false) => {
      g.beginPath();
      pts.forEach((q, i) => { const [x, z] = Q(q[0], q[1]); i ? g.lineTo(x, z) : g.moveTo(x, z); });
      if (close) g.closePath();
      g.stroke();
    };
    g.strokeStyle = 'rgba(245,245,240,.9)';
    g.lineWidth = Math.max(1, 0.12 * s);
    path([[mu, mv], [1 - mu, mv], [1 - mu, 1 - mv], [mu, 1 - mv]], true);
    if (sport === 'soccer') {
      path([[0.5, mv], [0.5, 1 - mv]]);
      const r = Math.min(9.15, W * 0.16), c: [number, number][] = [];
      for (let i = 0; i <= 24; i++) c.push([0.5 + (Math.cos((i / 24) * 6.2832) * r) / L, 0.5 + (Math.sin((i / 24) * 6.2832) * r) / W]);
      path(c);
      const bd = Math.min(16.5, L * 0.16) / L, bw = Math.min(20, W * 0.3) / W;
      for (const e of [0, 1]) path([[e ? 1 - mu : mu, 0.5 - bw], [e ? 1 - bd : bd, 0.5 - bw], [e ? 1 - bd : bd, 0.5 + bw], [e ? 1 - mu : mu, 0.5 + bw]]);
    } else if (sport === 'tennis') path([[0.5, 0], [0.5, 1]]), path([[0.25, 0.5], [0.75, 0.5]]);
  }
}

const VERT_HEAD = `varying vec3 vWP; varying vec3 vWN;\n`;
const FRAG_HEAD = `
varying vec3 vWP; varying vec3 vWN;
uniform sampler2D uAlb; uniform sampler2D uDetail; uniform vec4 uRect; uniform float uSnow, uWet, uAutumn, uDry, uNear;
`;
const FRAG_COL = `
vec2 guv = (vWP.xz - uRect.xy) * uRect.zw;
vec3 alb = texture2D(uAlb, guv).rgb;
float camD = length(vViewPosition);
vec4 n1 = texture2D(uDetail, vWP.xz * 0.37), n2 = texture2D(uDetail, vWP.xz * 0.053 + 0.37), n3 = texture2D(uDetail, vWP.xz * 0.0061);
float mxc = max(alb.r, max(alb.g, alb.b)), mnc = min(alb.r, min(alb.g, alb.b));
float green = smoothstep(0.0, 0.35, (alb.g - max(alb.r * 0.96, alb.b)) / (mxc + 1e-3) * 3.0);
float gray = 1.0 - smoothstep(0.10, 0.26, (mxc - mnc) / (mxc + 1e-3));
float nf = uNear * exp(-camD * 0.013);
alb = mix(alb, alb * vec3(1.32, 1.02, 0.55), green * uAutumn * 0.55);
alb = mix(alb, vec3(dot(alb, vec3(0.5))) * vec3(1.2, 1.1, 0.72), green * uDry * 0.6);
float g1 = mix(0.5, n1.r, nf), g2 = n2.r;
vec3 grassC = alb * (0.55 + 0.55 * g1 + 0.45 * g2) * mix(vec3(1.0), vec3(1.08, 1.0, 0.82), n3.a);
vec3 dirtC = alb * (0.62 + 0.5 * mix(0.5, n1.g, nf) + 0.3 * n2.g);
vec3 aspC = alb * (0.72 + 0.4 * mix(0.5, n1.b, nf) + 0.2 * n2.a);
vec3 col = mix(mix(dirtC, grassC, green), aspC, gray * (1.0 - green));
vec3 gn = normalize(vWN);
float slope = 1.0 - gn.y;
float rockA = smoothstep(0.30, 0.46, slope + (n2.g - 0.5) * 0.12);
float strata = texture2D(uDetail, vec2((vWP.x + vWP.z) * 0.02, vWP.y * 0.16)).g;
vec3 rockC = mix(vec3(0.30, 0.25, 0.18), vec3(0.62, 0.55, 0.42), strata) * (0.7 + 0.6 * n1.g);
col = mix(col, rockC, rockA);
col *= 1.0 - 0.38 * uWet * (0.6 + 0.4 * gray);
float snow = uSnow * smoothstep(0.35, 0.7, gn.y + (n2.a - 0.5) * 0.4) * smoothstep(0.0, 0.5, uSnow * 1.5 - n2.g * 0.5) * mix(1.0, 0.55, gray * uNear);
col = mix(col, vec3(0.86, 0.89, 0.94), clamp(snow, 0.0, 1.0));
float lumG = dot(col, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(vec3(lumG) * vec3(1.05, 1.0, 0.86), col, 0.74);
`;

export function makeGroundMaterial(alb: THREE.Texture, rect: THREE.Vector4, near: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  const own = { uAlb: { value: alb }, uRect: { value: rect }, uNear: { value: near ? 1 : 0 } };
  m.userData.own = own;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundUniforms, own);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = position + vec3(modelMatrix[3]); vWN = normal;');
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader.replace('#include <map_fragment>', FRAG_COL).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 wob = vec3(n1.r - n1.g, 0.0, n1.g - n1.b) * 0.55 * nf + vec3(n2.r - 0.5, 0.0, n2.g - 0.5) * 0.25 * uNear + vec3(strata - 0.5, n1.g - 0.5, 0.5 - strata) * rockA * 0.9;
        normal = normalize(normal + (viewMatrix * vec4(wob, 0.0)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'ground1';
  return m;
}
