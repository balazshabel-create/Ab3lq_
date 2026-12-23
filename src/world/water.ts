import * as THREE from 'three';
import { GridIndex } from '../core/grid';
import { pointInPoly, rng } from '../core/math';
import type { MapData } from './mapdata';

function waveNormals(size = 256): THREE.DataTexture {
  const h = new Float32Array(size * size), r = rng(77);
  const waves = Array.from({ length: 26 }, () => {
    const k = 2 + Math.floor(r() * 13), a = r() * 6.283;
    return [Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), r() * 6.283, 1 / (k + 1.5)];
  });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const w of waves) v += Math.sin(((x * w[0] + y * w[1]) / size) * 6.28318 + w[2]) * w[3];
    h[y * size + x] = v;
  }
  const d = new Uint8Array(size * size * 4), at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0, p = 0; y < size; y++) for (let x = 0; x < size; x++, p += 4) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * 2.2, ny = (at(x, y - 1) - at(x, y + 1)) * 2.2, l = Math.hypot(nx, ny, 1);
    d[p] = 127.5 + (nx / l) * 127.5;
    d[p + 1] = 127.5 + (ny / l) * 127.5;
    d[p + 2] = 127.5 + (1 / l) * 127.5;
    d[p + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class WaterSystem {
  group = new THREE.Group();
  private grid = new GridIndex(128);
  private u = { uT: { value: 0 }, uChop: { value: 1 } };

  constructor(private map: MapData) {
    const mk = (color: number, opacity: number) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.09, metalness: 0.05, transparent: opacity < 1, opacity, envMapIntensity: 2.2 });
      const nrm = { value: normals };
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.u, { uNrm: nrm });
        s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
        s.fragmentShader = 'varying vec3 vW; uniform float uT, uChop; uniform sampler2D uNrm;\n' + s.fragmentShader
          .replace('#include <normal_fragment_maps>', `
            float wd = length(vViewPosition);
            vec3 wa = texture2D(uNrm, vW.xz * 0.045 + vec2(uT * 0.011, uT * 0.007)).xyz + texture2D(uNrm, vW.zx * 0.13 - vec2(uT * 0.021, uT * 0.013)).xyz + texture2D(uNrm, vW.xz * 0.41 + vec2(-uT * 0.05, uT * 0.03)).xyz * 0.7;
            wa = wa * 2.0 - 2.7; float wk = uChop * 0.17 / (1.0 + wd * 0.006);
            normal = normalize((viewMatrix * vec4(normalize(vec3(wa.x * wk, 1.0, wa.y * wk)), 0.0)).xyz);`)
          .replace('#include <opaque_fragment>', `float wf = pow(1.0 - max(dot(normalize(vViewPosition), normal), 0.0), 4.0); diffuseColor.a = mix(diffuseColor.a, 1.0, clamp(wf + wd * 0.004, 0.0, 1.0));\n#include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => 'water';
      return m;
    };
    const normals = waveNormals();
    const lake = mk(0x2c4a44, 0.86), stream = mk(0x3b5046, 0.8), pool = mk(0x3fa6c4, 0.8);
    map.f.water.forEach((w, id) => {
      const ct: THREE.Vector2[] = [];
      for (let i = 0; i < w.o.length; i += 2) ct.push(new THREE.Vector2(w.o[i], w.o[i + 1]));
      const holes = w.h.map((h) => { const o: THREE.Vector2[] = []; for (let i = 0; i < h.length; i += 2) o.push(new THREE.Vector2(h[i], h[i + 1])); return o; });
      this.group.add(this.flat(ct, holes, w.l, lake));
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const p of ct) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.y)), (z1 = Math.max(z1, p.y));
      this.grid.insert(id, x0, z0, x1, z1);
    });
    for (const p of map.f.pools) {
      const ct: THREE.Vector2[] = [];
      let y = -1e9;
      for (let i = 0; i < p.length; i += 2) ct.push(new THREE.Vector2(p[i] / 10, p[i + 1] / 10)), (y = Math.max(y, map.height(p[i] / 10, p[i + 1] / 10)));
      this.group.add(this.flat(ct, [], y + 0.12, pool));
    }
    // streams: one merged ribbon mesh
    const v: number[] = [], ix: number[] = [];
    for (const s of map.f.streams) {
      const p = s.p, n = p.length / 3;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[b * 3] - p[a * 3], dz = p[b * 3 + 1] - p[a * 3 + 1], l = Math.hypot(dx, dz) || 1, w = s.w * 0.62;
        const x = p[i * 3] / 10, z = p[i * 3 + 1] / 10, y = p[i * 3 + 2] / 10, k = v.length / 3;
        v.push(x + (dz / l) * w, y, z - (dx / l) * w, x - (dz / l) * w, y, z + (dx / l) * w);
        if (i) ix.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, stream);
    m.frustumCulled = false;
    this.group.add(m);
  }
  private flat(ct: THREE.Vector2[], holes: THREE.Vector2[][], y: number, mat: THREE.Material) {
    if (!THREE.ShapeUtils.isClockWise(ct)) ct.reverse();
    const tri = THREE.ShapeUtils.triangulateShape(ct, holes), all = [...ct, ...holes.flat()], p = new Float32Array(all.length * 3), n = new Float32Array(all.length * 3);
    all.forEach((q, i) => { p.set([q.x, y, q.y], i * 3); n[i * 3 + 1] = 1; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    const ix: number[] = [];
    for (const [a, b, c] of tri) {
      const up = (all[b].y - all[a].y) * (all[c].x - all[a].x) - (all[b].x - all[a].x) * (all[c].y - all[a].y);
      up > 0 ? ix.push(a, b, c) : ix.push(a, c, b);
    }
    g.setIndex(ix);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }
  update(dt: number, wind: number, rain: number) {
    this.u.uT.value += dt * (0.7 + wind);
    this.u.uChop.value = 0.6 + wind * 1.1 + rain * 0.8;
  }
  /** Water surface level at a point, or null on dry land. */
  level(x: number, z: number): number | null {
    for (const id of this.grid.near(x, z, 0.1)) {
      const w = this.map.f.water[id];
      if (pointInPoly(x, z, w.o) && !w.h.some((h) => pointInPoly(x, z, h))) return w.l;
    }
    return null;
  }
  nameAt(x: number, z: number, r = 0): string {
    for (const id of this.grid.near(x, z, r + 0.1)) if (this.map.f.water[id].n) return this.map.f.water[id].n;
    return '';
  }
}
