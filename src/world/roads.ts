import * as THREE from 'three';
import { groundUniforms } from './ground';
import { type Edge, EF, type MapData, RC } from './mapdata';
import type { TileListener } from './terrain';
import type { WorldIndex } from './index';
import type { Surfaces } from './surfaces';

/** Atlas columns, one per road cross-section. */
const COL = { two: 0, plain: 1, motorway: 2, one: 3, cycle: 4, paved: 5, rail: 6, wide: 7 };
const NC = 8;

function roadAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 128, H = 1024;
  c.width = W * NC;
  c.height = H;
  const g = c.getContext('2d')!;
  // the length of the texture stands for 24 m of road
  const cell = (k: number, base: string, f?: (x: number) => void) => {
    g.save();
    g.beginPath();
    g.rect(k * W, 0, W, H);
    g.clip();
    g.fillStyle = base;
    g.fillRect(k * W, 0, W, H);
    for (let i = 0; i < 5200; i++) {
      const v = Math.random();
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.05 * v})` : `rgba(0,0,0,${0.14 * (1 - v)})`;
      g.fillRect(k * W + Math.random() * W, Math.random() * H, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
    }
    // tyre polish + a few patched cracks
    for (let i = 0; i < 5; i++) {
      g.strokeStyle = 'rgba(28,28,30,.35)';
      g.lineWidth = 1.2;
      g.beginPath();
      let x = k * W + Math.random() * W, y = Math.random() * H;
      g.moveTo(x, y);
      for (let s = 0; s < 9; s++) g.lineTo((x += (Math.random() - 0.5) * 16), (y += Math.random() * 26));
      g.stroke();
    }
    f?.(k * W);
    g.restore();
  };
  const white = 'rgba(232,232,226,.92)';
  const dash = (x: number, w: number, on: number, off: number) => { for (let y = 0; y < H; y += on + off) g.fillRect(x, y, w, on); };
  const edges = (x: number, w = 3) => { g.fillStyle = white; g.fillRect(x + 5, 0, w, H); g.fillRect(x + W - 5 - w, 0, w, H); };
  cell(COL.two, '#55555a', (x) => { edges(x); g.fillStyle = white; dash(x + W / 2 - 1.5, 3, 128, 128); });
  cell(COL.plain, '#5c5c60', (x) => { g.fillStyle = 'rgba(110,104,92,.55)'; g.fillRect(x, 0, 3, H); g.fillRect(x + W - 3, 0, 3, H); });
  cell(COL.motorway, '#4d4d52', (x) => {
    g.fillStyle = white;
    g.fillRect(x + 6, 0, 2.5, H);
    g.fillRect(x + W - 34, 0, 2.5, H);
    dash(x + 49, 2, 170, 171);
  });
  cell(COL.one, '#57575c', (x) => edges(x, 2.5));
  cell(COL.cycle, '#7d6460', (x) => { g.fillStyle = 'rgba(240,240,235,.8)'; dash(x + W / 2 - 2, 4, 42, 86); });
  cell(COL.paved, '#a39a8c', (x) => {
    for (let y = 0; y < H; y += 10) for (let i = 0; i < 8; i++) {
      g.fillStyle = `rgba(${Math.random() > 0.5 ? '70,60,50' : '240,232,220'},${Math.random() * 0.22})`;
      g.fillRect(x + i * 16 + (y % 20 ? 8 : 0), y, 15, 9);
    }
  });
  cell(COL.rail, '#7a7067', (x) => {
    for (let i = 0; i < 2600; i++) { const v = 70 + Math.random() * 90; g.fillStyle = `rgb(${v},${v * 0.94},${v * 0.86})`; g.fillRect(x + Math.random() * W, Math.random() * H, 3, 3); }
    g.fillStyle = '#8d8a84';
    for (let y = 0; y < H; y += H / 40) g.fillRect(x + 14, y, 100, 11);
    for (const k of [35, 88]) { g.fillStyle = '#4b3a2e'; g.fillRect(x + k, 0, 6, H); g.fillStyle = '#b9bdc4'; g.fillRect(x + k + 1.5, 0, 2.5, H); }
  });
  cell(COL.wide, '#515156', (x) => { edges(x, 2); g.fillStyle = white; g.fillRect(x + W / 2 - 2, 0, 1.4, H); g.fillRect(x + W / 2 + 1, 0, 1.4, H); dash(x + W * 0.26, 1.8, 128, 128); dash(x + W * 0.74, 1.8, 128, 128); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Crisp road ribbons draped on the near terrain tiles, built and dropped together with them. */
export class Roads implements TileListener {
  group = new THREE.Group();
  mat: THREE.MeshStandardMaterial;
  private tiles = new Map<string, THREE.Mesh>();

  constructor(private map: MapData, private idx: WorldIndex, private surf: Surfaces) {
    this.mat = new THREE.MeshStandardMaterial({ map: roadAtlas(), roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSnow = groundUniforms.uSnow;
      sh.uniforms.uWet = groundUniforms.uWet;
      sh.fragmentShader = 'uniform float uSnow, uWet;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 1.0 - 0.42 * uWet; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.7), uSnow * 0.5);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * (1.0 - 0.62 * uWet);');
    };
  }

  private column(e: Edge): number {
    if (e.cls === RC.rail) return COL.rail;
    if (e.cls === RC.motorway) return COL.motorway;
    if (e.cls === RC.cycleway) return COL.cycle;
    if (e.cls >= RC.pedestrian) return COL.paved;
    if (e.cls <= RC.tertiary) return e.flags & EF.oneway || e.cls === RC.motorwayLink || e.cls === RC.trunkLink ? COL.one : e.width > 12 ? COL.wide : COL.two;
    return COL.plain;
  }
  private meshed(e: Edge) {
    return !(e.flags & EF.tunnel) && (e.cls === RC.rail || (!(e.flags & EF.unpaved) && (e.cls <= RC.pedestrian || e.cls === RC.footway || e.cls === RC.steps)));
  }

  onTile(x0: number, z0: number, size: number, key: string) {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], ix: number[] = [];
    const H = (x: number, z: number) => this.map.height(x, z), nrm = { x: 0, y: 1, z: 0 };
    const inT = (x: number, z: number) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
    for (const id of this.idx.edges.query(x0, z0, x0 + size, z0 + size).slice()) {
      const e = this.map.edges[id];
      if (!this.meshed(e) || e.flags & EF.bridge) continue;
      const p = e.pts, col = this.column(e), across = e.width > 5 ? 4 : e.width > 3 ? 3 : 2, lift = 0.05 + 0.012 * Math.max(0, 14 - e.cls) * 0.6;
      const marked = col === COL.two || col === COL.one || col === COL.wide;
      const trimA = marked && this.busy(e.a) ? 7 : 0, trimB = marked && this.busy(e.b) ? 7 : 0;
      const n = p.length / 2;
      let prev = -1;
      let prevPlain = false;
      const row = (x: number, z: number, nx: number, nz: number, s: number, plain: boolean) => {
        const b = pos.length / 3, c = plain ? COL.plain : col;
        for (let k = 0; k <= across; k++) {
          const f = k / across - 0.5, px = x + nx * f * e.width, pz = z + nz * f * e.width;
          pos.push(px - x0, H(px, pz) + lift, pz - z0);
          this.map.normal(px, pz, nrm);
          nor.push(nrm.x, nrm.y, nrm.z);
          uv.push((c + 0.01 + (k / across) * 0.98) / NC, s / 24);
        }
        return b;
      };
      for (let i = 0; i < n - 1; i++) {
        const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3], L = e.cum[i + 1] - e.cum[i];
        if (L < 0.01) continue;
        const dx = (bx - ax) / L, dz = (bz - az) / L;
        const miter = (q: number): [number, number] => {
          let mx = -dz, mz = dx;
          const o = q === i ? i - 1 : i + 1;
          if (o >= 0 && o < n - 1) {
            const l = e.cum[o + 1] - e.cum[o] || 1, ox = (p[o * 2 + 2] - p[o * 2]) / l, oz = (p[o * 2 + 3] - p[o * 2 + 1]) / l;
            mx = -dz - oz;
            mz = dx + ox;
            const k = Math.hypot(mx, mz) || 1, c = (mx * -dz + mz * dx) / k;
            const m = Math.min(1.6, 1 / Math.max(0.3, c)) / k;
            return [mx * m, mz * m];
          }
          return [mx, mz];
        };
        const steps = Math.max(1, Math.ceil(L / 3.5));
        for (let s = i === 0 || prev < 0 ? 0 : 1; s <= steps; s++) {
          const t = s / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t, S = e.cum[i] + L * t;
          const [nx, nz] = s === 0 ? miter(i) : s === steps ? miter(i + 1) : [-dz, dx];
          if (!inT(x, z) && !inT(x + dx * 3.6, z + dz * 3.6) && !inT(x - dx * 3.6, z - dz * 3.6)) { prev = -1; continue; }
          const plain = S < trimA || S > e.len - trimB;
          if (prev >= 0 && plain !== prevPlain) {
            const px = x, pz = z; // duplicate the row so that atlas columns never interpolate
            const b0 = row(px, pz, nx, nz, S, prevPlain);
            for (let k = 0; k < across; k++) ix.push(prev + k, prev + k + 1, b0 + k, prev + k + 1, b0 + k + 1, b0 + k);
            prev = row(px, pz, nx, nz, S, plain);
          } else {
            const b = row(x, z, nx, nz, S, plain);
            if (prev >= 0) for (let k = 0; k < across; k++) ix.push(prev + k, prev + k + 1, b + k, prev + k + 1, b + k + 1, b + k);
            prev = b;
          }
          prevPlain = plain;
        }
      }
    }
    // junction discs close the wedge gaps between ribbons
    const done = new Set<number>();
    for (const id of this.idx.edges.query(x0, z0, x0 + size, z0 + size).slice()) {
      const e = this.map.edges[id];
      for (const q of [e.a, e.b]) {
        const nd = this.map.nodes[q];
        if (done.has(q) || !inT(nd.x, nd.z)) continue;
        done.add(q);
        let r = 0, cls = 99, rail = false;
        for (const k of nd.edges) {
          const o = this.map.edges[k];
          if (o.flags & EF.bridge) { r = 0; break; }
          if (o.cls === RC.rail) rail = true;
          else if (this.meshed(o)) (r = Math.max(r, o.width / 2)), (cls = Math.min(cls, o.cls));
        }
        if (rail || !r || nd.edges.length < 2 || cls >= RC.cycleway) continue;
        const b = pos.length / 3, S = 12, lift = 0.05 + 0.0072 * Math.max(0, 14 - cls) + 0.004;
        for (let k = 0; k <= S; k++) {
          const a = (k / S) * 6.28318, rr = k === S ? 0 : r, x = nd.x + Math.cos(a) * rr, z = nd.z + Math.sin(a) * rr;
          pos.push(x - x0, H(x, z) + lift, z - z0);
          this.map.normal(x, z, nrm);
          nor.push(nrm.x, nrm.y, nrm.z);
          uv.push((COL.plain + 0.5 + Math.cos(a) * 0.4 * (rr / r)) / NC, (nd.z + Math.sin(a) * rr) / 24);
        }
        for (let k = 0; k < S; k++) ix.push(b + S, b + ((k + 1) % S), b + k);
      }
    }
    if (!ix.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    const m = new THREE.Mesh(g, this.mat);
    m.position.set(x0, 0, z0);
    m.receiveShadow = true;
    this.tiles.set(key, m);
    this.group.add(m);
  }
  offTile(key: string) {
    const m = this.tiles.get(key);
    if (!m) return;
    this.group.remove(m);
    m.geometry.dispose();
    this.tiles.delete(key);
  }
  private busy(n: number) {
    let k = 0;
    for (const id of this.map.nodes[n].edges) if (this.map.edges[id].cls <= RC.service) k++;
    return k >= 3;
  }

  /** Decks, parapets and piers of all bridges (always loaded, there are only ~90). */
  buildBridges(): THREE.Group {
    const out = new THREE.Group();
    const top: number[] = [], tuv: number[] = [], tix: number[] = [], con: number[] = [], cix: number[] = [], rail: number[] = [], rix: number[] = [];
    const quad = (v: number[], ix: number[], a: number[], b: number[], c: number[], d: number[]) => {
      const k = v.length / 3;
      v.push(...a, ...b, ...c, ...d);
      ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    for (const e of this.map.edges) {
      if (!(e.flags & EF.bridge) || !e.deck || e.flags & EF.viaduct) continue;
      const p = e.pts, n = p.length / 2, big = e.cls <= RC.service || e.cls === RC.rail, hw = e.width / 2 + (e.cls === RC.rail ? 0.9 : big ? 0.7 : 0.15);
      const th = big ? 0.9 : 0.3, col = this.meshed(e) ? this.column(e) : COL.paved;
      const P = this.surf.addDeck(e, hw);
      for (let i = 0; i < P.length - 1; i++) {
        const A = P[i], B = P[i + 1], L = Math.hypot(B.x - A.x, B.z - A.z) || 1, nx = -(B.z - A.z) / L, nz = (B.x - A.x) / L;
        const c = (q: { x: number; y: number; z: number }, s: number, dy: number) => [q.x + nx * hw * s, q.y + dy, q.z + nz * hw * s];
        const k = top.length / 3;
        top.push(...c(A, -1, 0), ...c(A, 1, 0), ...c(B, 1, 0), ...c(B, -1, 0));
        tuv.push((col + 0.02) / NC, A.s / 24, (col + 0.98) / NC, A.s / 24, (col + 0.98) / NC, B.s / 24, (col + 0.02) / NC, B.s / 24);
        tix.push(k, k + 1, k + 2, k, k + 2, k + 3);
        quad(con, cix, c(A, 1, 0), c(A, 1, -th), c(B, 1, -th), c(B, 1, 0));
        quad(con, cix, c(B, -1, 0), c(B, -1, -th), c(A, -1, -th), c(A, -1, 0));
        quad(con, cix, c(A, -1, -th), c(B, -1, -th), c(B, 1, -th), c(A, 1, -th));
        if (P[i].ramp && P[i + 1].ramp) continue;
        for (const s of [-1, 1]) {
          const h = big ? 1.05 : 1.1, bar = (y0: number, y1: number, V: number[], I: number[]) => {
            quad(V, I, c(A, s, y0), c(B, s, y0), c(B, s, y1), c(A, s, y1));
            quad(V, I, c(B, s, y0), c(A, s, y0), c(A, s, y1), c(B, s, y1));
          };
          if (big && e.cls !== RC.rail) bar(0, 0.45, con, cix);
          bar(h - 0.09, h, rail, rix);
          bar(h * 0.62, h * 0.62 + 0.06, rail, rix);
          const posts = Math.max(1, Math.round(L / 2.2));
          for (let k2 = 0; k2 <= posts; k2++) {
            const t = k2 / posts, q = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, z: A.z + (B.z - A.z) * t }, d = 0.04;
            const o = (sx: number, dy: number) => [q.x + nx * hw * s + ((B.x - A.x) / L) * sx, q.y + dy, q.z + nz * hw * s + ((B.z - A.z) / L) * sx];
            quad(rail, rix, o(-d, 0), o(d, 0), o(d, h), o(-d, h));
            quad(rail, rix, o(d, 0), o(-d, 0), o(-d, h), o(d, h));
          }
        }
      }
      // piers wherever the deck is high above ground
      if (big && e.len > 16) {
        const k = Math.max(1, Math.floor(e.len / 20));
        for (let i = 1; i <= k; i++) {
          const s = (e.len * i) / (k + 1);
          let j = 0;
          while (j < n - 2 && e.cum[j + 1] < s) j++;
          const t = (s - e.cum[j]) / (e.cum[j + 1] - e.cum[j]), x = p[j * 2] + (p[j * 2 + 2] - p[j * 2]) * t, z = p[j * 2 + 1] + (p[j * 2 + 3] - p[j * 2 + 1]) * t;
          const y = e.deck[j] + (e.deck[j + 1] - e.deck[j]) * t - th, g = this.map.height(x, z) - 1;
          if (y - g < 3.4) continue;
          if (this.onRoad(x, z, e)) continue;
          const L = e.cum[j + 1] - e.cum[j], dx = (p[j * 2 + 2] - p[j * 2]) / L, dz = (p[j * 2 + 3] - p[j * 2 + 1]) / L, w = hw * 0.75, d = 0.45;
          const c = (a: number, b: number, yy: number) => [x + dx * a * d - dz * b * w, yy, z + dz * a * d + dx * b * w];
          for (const [a0, b0, a1, b1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
            quad(con, cix, c(a0, b0, g), c(a1, b1, g), c(a1, b1, y), c(a0, b0, y));
            quad(con, cix, c(a1, b1, g), c(a0, b0, g), c(a0, b0, y), c(a1, b1, y));
          }
        }
      }
    }
    const mk = (v: number[], ix: number[], mat: THREE.Material, uv?: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(ix);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      out.add(m);
    };
    const tm = this.mat.clone();
    tm.polygonOffset = false;
    tm.side = THREE.DoubleSide;
    mk(top, tix, tm, tuv);
    mk(con, cix, new THREE.MeshLambertMaterial({ color: 0xa7a59e, side: THREE.DoubleSide }));
    mk(rail, rix, new THREE.MeshLambertMaterial({ color: 0x5d6b66 }));
    return out;
  }
  private onRoad(x: number, z: number, self: Edge) {
    for (const id of this.idx.edges.near(x, z, 8)) {
      const o = this.map.edges[id];
      if (o === self || o.flags & EF.bridge || (o.cls > RC.service && o.cls !== RC.rail)) continue;
      const p = o.pts;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l));
        if (Math.hypot(p[i] + dx * t - x, p[i + 1] + dz * t - z) < o.width / 2 + 1) return true;
      }
    }
    return false;
  }
}
