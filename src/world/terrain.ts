import * as THREE from 'three';
import { Cover } from './cover';
import { type GroundPainter, makeGroundMaterial } from './ground';
import type { MapData } from './mapdata';

const N = 64;
interface Node { i: number; j: number; size: number; mesh: THREE.Mesh | null; near: boolean; res: number; used: number; mat?: THREE.MeshLambertMaterial; tex?: THREE.CanvasTexture }

/** Hook that lets vegetation / props live and die with the 320 m leaf tiles. */
export interface TileListener { onTile(x0: number, z0: number, size: number, key: string): void; offTile(key: string): void }

/**
 * Quadtree terrain. 320 m leaves carry the full 5 m height grid plus a painted ground texture,
 * larger nodes use 10/20/40 m grids and the world texture, with woodland extruded as a canopy.
 */
export class Terrain {
  group = new THREE.Group();
  listeners: TileListener[] = [];
  private nodes = new Map<string, Node>();
  private index: THREE.BufferAttribute;
  private farMat: THREE.MeshLambertMaterial;
  private frame = 0;
  private shown = new Set<Node>();
  private wanted: { n: Node; pr: number }[] = [];
  splitK = 1.15;
  ready = 0;

  constructor(private map: MapData, private painter: GroundPainter, worldTex: THREE.Texture) {
    const M = map.meta;
    this.farMat = makeGroundMaterial(worldTex, new THREE.Vector4(M.x0, M.z0, 1 / M.w, 1 / M.h), false);
    this.index = this.makeIndex();
    this.group.add(this.makeHorizon());
  }

  private makeIndex() {
    const ix: number[] = [], W = N + 1;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * W + i; ix.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    // skirts: a lowered copy of the border ring hides cracks between levels
    const ring: number[] = [];
    for (let i = 0; i < N; i++) ring.push(i);
    for (let j = 0; j < N; j++) ring.push(j * W + N);
    for (let i = N; i > 0; i--) ring.push(N * W + i);
    for (let j = N; j > 0; j--) ring.push(j * W);
    this.ring = ring;
    const b = W * W, R = ring.length;
    for (let k = 0; k < R; k++) { const n = (k + 1) % R; ix.push(ring[k], ring[n], b + k, ring[n], b + n, b + k); }
    return new THREE.BufferAttribute(new Uint16Array(ix), 1);
  }
  private ring: number[] = [];

  private buildGeometry(x0: number, z0: number, size: number): THREE.BufferGeometry {
    const M = this.map.meta, H = this.map.heights, C = this.map.cover, st = size / 320, W = N + 1, n = W * W + this.ring.length;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    const i0 = Math.round((x0 - M.x0) / M.cell), j0 = Math.round((z0 - M.z0) / M.cell);
    const canopy = st > 1;
    let mn = 1e9, mx = -1e9;
    for (let j = 0, p = 0; j < W; j++)
      for (let i = 0; i < W; i++, p += 3) {
        const gi = Math.min(M.nx - 1, i0 + i * st), gj = Math.min(M.nz - 1, j0 + j * st), k = gj * M.nx + gi;
        let y = H[k];
        const a = Math.max(0, gi - st), b = Math.min(M.nx - 1, gi + st), c = Math.max(0, gj - st), d = Math.min(M.nz - 1, gj + st);
        let hx = H[gj * M.nx + b] - H[gj * M.nx + a], hz = H[d * M.nx + gi] - H[c * M.nx + gi];
        if (canopy) {
          const f = (q: number) => (C[q] === Cover.forest ? 1 : C[q] === Cover.scrub ? 0.25 : 0);
          const cf = f(k), up = 8.5;
          if (cf) y += up * cf * (0.75 + 0.5 * (((gi * 7919 + gj * 104729) % 97) / 97));
          hx += (f(gj * M.nx + b) - f(gj * M.nx + a)) * up;
          hz += (f(d * M.nx + gi) - f(c * M.nx + gi)) * up;
        }
        pos[p] = M.x0 + gi * M.cell - x0;
        pos[p + 1] = y;
        pos[p + 2] = M.z0 + gj * M.cell - z0;
        const e = (b - a) * M.cell || 1, g = (d - c) * M.cell || 1, nx = -hx / e, nz = -hz / g, l = Math.hypot(nx, 1, nz);
        nor[p] = nx / l;
        nor[p + 1] = 1 / l;
        nor[p + 2] = nz / l;
        if (y < mn) mn = y;
        if (y > mx) mx = y;
      }
    for (let k = 0, p = W * W * 3; k < this.ring.length; k++, p += 3) {
      const s = this.ring[k] * 3;
      pos[p] = pos[s];
      pos[p + 1] = pos[s + 1] - 4 * st - 2;
      pos[p + 2] = pos[s + 2];
      nor[p] = nor[s];
      nor[p + 1] = nor[s + 1];
      nor[p + 2] = nor[s + 2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(this.index);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, mn - 4 * st - 2, 0), new THREE.Vector3(size, mx, size));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  }

  private makeHorizon(): THREE.Mesh {
    const M = this.map.meta, h = M.horizon, n = h.n, pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), ix: number[] = [];
    const inW = (x: number, z: number) => x > M.x0 + 5 && x < M.x0 + M.w - 5 && z > M.z0 + 5 && z < M.z0 + M.h - 5;
    // vertices close to the border are snapped onto it so there is no gap between the detailed map and the surround
    for (let j = 0, p = 0; j < n; j++)
      for (let i = 0; i < n; i++, p += 3) {
        let x = h.x0 + i * h.step, z = h.z0 + j * h.step, y = this.map.horizon[j * n + i];
        const cx = Math.min(Math.max(x, M.x0), M.x0 + M.w), cz = Math.min(Math.max(z, M.z0), M.z0 + M.h);
        if (!inW(x, z) && Math.hypot(cx - x, cz - z) < h.step * 1.05) (x = cx), (z = cz), (y = this.map.height(x, z) - 0.6);
        else if (inW(x, z)) y -= 120;
        pos[p] = x;
        pos[p + 1] = y;
        pos[p + 2] = z;
        const w = 0.5 + 0.5 * Math.sin(x * 0.0021 + Math.sin(z * 0.0013) * 2) * Math.cos(z * 0.0017), f = y > 210 ? 0.25 : w;
        col[p] = 0.07 + 0.17 * f;
        col[p + 1] = 0.11 + 0.13 * f;
        col[p + 2] = 0.05 + 0.05 * f;
      }
    for (let j = 0; j < n - 1; j++)
      for (let i = 0; i < n - 1; i++) {
        const x = h.x0 + (i + 0.5) * h.step, z = h.z0 + (j + 0.5) * h.step, m = h.step * 0.6;
        if (x > M.x0 + m && x < M.x0 + M.w - m && z > M.z0 + m && z < M.z0 + M.h - m) continue;
        const a = j * n + i;
        ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.frustumCulled = false;
    return m;
  }

  private node(i: number, j: number, size: number): Node {
    const k = `${size}:${i}:${j}`;
    let n = this.nodes.get(k);
    if (!n) this.nodes.set(k, (n = { i, j, size, mesh: null, near: size === 320, res: 0, used: 0 }));
    return n;
  }
  private origin(n: Node): [number, number] {
    return [this.map.meta.x0 + n.i * n.size, this.map.meta.z0 + n.j * n.size];
  }
  private exists(n: Node) {
    return n.i * n.size < this.map.meta.w && n.j * n.size < this.map.meta.h;
  }
  private distTo(n: Node, x: number, z: number) {
    const [a, b] = this.origin(n);
    return Math.hypot(Math.max(a - x, 0, x - a - n.size), Math.max(b - z, 0, z - b - n.size));
  }

  private build(n: Node) {
    const [x, z] = this.origin(n);
    let mat = this.farMat;
    if (n.near) {
      n.res = 512;
      n.tex = this.painter.chunkTexture(x, z, 320, n.res);
      mat = n.mat = makeGroundMaterial(n.tex, new THREE.Vector4(x, z, 1 / 320, 1 / 320), true);
    }
    const m = new THREE.Mesh(this.buildGeometry(x, z, n.size), mat);
    m.position.set(x, 0, z);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.visible = false;
    n.mesh = m;
    this.group.add(m);
    if (n.near) for (const l of this.listeners) l.onTile(x, z, 320, `${n.i}:${n.j}`);
  }
  private dispose(n: Node) {
    if (!n.mesh) return;
    this.group.remove(n.mesh);
    n.mesh.geometry.setIndex(null); // the index buffer is shared
    n.mesh.geometry.dispose();
    n.mat?.dispose();
    n.tex?.dispose();
    n.mesh = null;
    if (n.near) for (const l of this.listeners) l.offTile(`${n.i}:${n.j}`);
  }

  private select(n: Node, x: number, z: number) {
    if (!this.exists(n)) return;
    n.used = this.frame;
    const d = this.distTo(n, x, z);
    if (n.size > 320 && d < n.size * this.splitK) {
      const kids: Node[] = [];
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const c = this.node(n.i * 2 + a, n.j * 2 + b, n.size / 2);
        if (this.exists(c)) kids.push(c);
      }
      let ok = true;
      for (const c of kids) if (!c.mesh) (ok = false), (c.used = this.frame), this.wanted.push({ n: c, pr: this.distTo(c, x, z) / c.size });
      if (ok || !n.mesh) {
        for (const c of kids) this.select(c, x, z);
        return;
      }
    }
    if (n.mesh) this.shown.add(n);
    else this.wanted.push({ n, pr: d / n.size });
  }

  /** @param budget ms that may be spent on building tiles this frame */
  update(x: number, z: number, budget = 4) {
    this.frame++;
    const old = this.shown;
    this.shown = new Set();
    this.wanted.length = 0;
    const R = 2560;
    for (let i = 0; i < Math.ceil(this.map.meta.w / R); i++) for (let j = 0; j < Math.ceil(this.map.meta.h / R); j++) this.select(this.node(i, j, R), x, z);
    for (const n of old) if (!this.shown.has(n) && n.mesh) n.mesh.visible = false;
    for (const n of this.shown) n.mesh!.visible = true;
    this.wanted.sort((a, b) => a.pr - b.pr);
    const t0 = performance.now();
    for (const w of this.wanted) {
      if (!w.n.mesh) this.build(w.n);
      if (performance.now() - t0 > budget) break;
    }
    // sharper ground texture right around the player
    if (performance.now() - t0 < budget)
      for (const n of this.shown) {
        if (!n.near) continue;
        const want = this.distTo(n, x, z) < 110 ? 1280 : 512;
        if (want > n.res || (want < n.res && this.distTo(n, x, z) > 260)) {
          const [a, b] = this.origin(n);
          n.res = want;
          n.tex = this.painter.chunkTexture(a, b, 320, want, n.tex);
          n.mat!.userData.own.uAlb.value = n.tex;
          break;
        }
      }
    if (this.frame % 60 === 0) for (const n of this.nodes.values()) if (n.mesh && this.frame - n.used > 240 && n.size < 2560) this.dispose(n);
    this.ready = this.wanted.length;
  }
  /** Build everything needed around a point, e.g. before the first frame or after a teleport. */
  warm(x: number, z: number) {
    for (let k = 0; k < 40; k++) {
      this.update(x, z, 1e9);
      if (!this.wanted.length) break;
    }
    this.update(x, z, 1e9);
  }
  stats() {
    return { tiles: this.shown.size, pending: this.wanted.length };
  }
}
