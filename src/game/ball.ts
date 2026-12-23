import * as THREE from 'three';
import type { Surfaces } from '../world/surfaces';

/** A bouncing ball for football and basketball. */
export class Ball {
  mesh: THREE.Mesh;
  vel = new THREE.Vector3();
  held = false;
  r: number;
  static heard: ((v: number) => void) | null = null;
  lastKick = 0;
  constructor(public kind: 'foot' | 'basket', private surf: Surfaces) {
    this.r = kind === 'foot' ? 0.11 : 0.12;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = kind === 'foot' ? '#f4f4f2' : '#c8692c';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = g.strokeStyle = kind === 'foot' ? '#1c1c20' : '#2a1a12';
    g.lineWidth = 3;
    if (kind === 'foot') for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { g.beginPath(); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283 - 1.57, x = 16 + i * 32 + (j % 2) * 16 + Math.cos(a) * 9, y = 22 + j * 42 + Math.sin(a) * 9; k ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill(); }
    else { for (const x of [0, 32, 64, 96]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); } g.beginPath(); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(this.r, 18, 14), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
    this.mesh.castShadow = true;
  }
  get pos() { return this.mesh.position; }
  kick(dx: number, dz: number, v: number, up = 0.25) {
    const l = Math.hypot(dx, dz) || 1;
    this.vel.set((dx / l) * v, v * up, (dz / l) * v);
    this.lastKick = performance.now();
  }
  update(dt: number) {
    if (this.held) return;
    const p = this.pos, v = this.vel;
    v.y -= 9.8 * dt;
    p.addScaledVector(v, dt);
    const g = this.surf.ground(p.x, p.z, p.y + 0.3, 0.5) + this.r;
    if (p.y < g) {
      if (v.y < -1) Ball.heard?.(-v.y);
      p.y = g;
      v.y = v.y < -0.7 ? -v.y * (this.kind === 'foot' ? 0.55 : 0.74) : 0;
      const f = Math.exp(-(this.kind === 'foot' ? 0.75 : 0.6) * dt * (Math.abs(v.y) < 0.2 ? 1 : 0.4));
      v.x *= f;
      v.z *= f;
      // roll down slopes
      if (v.y === 0) { const e = 0.5, sx = this.surf.ground(p.x + e, p.z, p.y, 0.6) - this.surf.ground(p.x - e, p.z, p.y, 0.6), sz = this.surf.ground(p.x, p.z + e, p.y, 0.6) - this.surf.ground(p.x, p.z - e, p.y, 0.6); if (Math.abs(sx) > 0.05) v.x -= sx * 4 * dt; if (Math.abs(sz) > 0.05) v.z -= sz * 4 * dt; }
    }
    const q = { x: p.x, z: p.z }, hit = { nx: 0, nz: 0 };
    if (this.surf.resolve(q, this.r + 0.02, p.y - 0.05, p.y + 0.1, hit)) {
      const n = v.x * hit.nx + v.z * hit.nz;
      if (n < 0) (v.x -= hit.nx * n * 1.6), (v.z -= hit.nz * n * 1.6);
      p.x = q.x;
      p.z = q.z;
    }
    const s = Math.hypot(v.x, v.z);
    if (s < 0.06 && v.y === 0) v.x = v.z = 0;
    else this.mesh.rotateOnWorldAxis(new THREE.Vector3(v.z / (s || 1), 0, -v.x / (s || 1)), (s * dt) / this.r);
  }
}
