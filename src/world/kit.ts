import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type G = THREE.BufferGeometry;
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Collects coloured primitives and merges them into one mesh per material. */
export class Kit {
  parts: G[] = [];
  /** 1 = the following parts light up at night (stored in uv.x) */
  glow = 0;
  constructor(private keepUV = false) {}
  add(g: G, color: number, m?: THREE.Matrix4) {
    g = g.index ? g.toNonIndexed() : g;
    if (m) g.applyMatrix4(m);
    const n = g.attributes.position.count, c = new Float32Array(n * 3), q = new THREE.Color(color);
    for (let i = 0; i < n; i++) c.set([q.r, q.g, q.b], i * 3);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (this.keepUV) { if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); }
    else g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(this.glow), 2));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.parts.push(g);
    return this;
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rz = 0, rx = 0) {
    return this.add(new THREE.BoxGeometry(sx, sy, sz), color, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z));
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, color: number, seg = 12, ry = 0) {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, seg), color, new THREE.Matrix4().makeRotationY(ry).setPosition(x, y + h / 2, z));
  }
  /** beam between two points */
  beam(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, color: number) {
    const l = a.distanceTo(b), m = new THREE.Matrix4().lookAt(a, b, V(0, 1, 0)).setPosition(a.clone().add(b).multiplyScalar(0.5));
    return this.add(new THREE.BoxGeometry(w, h, l), color, m);
  }
  lathe(x: number, y: number, z: number, pts: [number, number][], color: number, seg = 16) {
    return this.add(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), color, new THREE.Matrix4().makeTranslation(x, y, z));
  }
  geo(): G {
    return mergeGeometries(this.parts)!;
  }
  mesh(mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(mergeGeometries(this.parts)!, mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

/** Simple lettered sign. */
export function textPlane(text: string, w: number, h: number, bg: string, fg: string, font = 'bold 74px "Segoe UI", Arial, sans-serif'): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.max(32, Math.round((512 * h) / w));
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = Math.min(74, c.height * 0.72);
  do { g.font = font.replace(/\d+px/, `${size}px`); size -= 3; } while (g.measureText(text).width > c.width * 0.92 && size > 12);
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
}
