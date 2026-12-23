import * as THREE from 'three';
import { hash2, rng } from '../core/math';
import { type G, Kit, textPlane, V } from './kit';
import type { Buildings } from './buildings';
import { type MapData, RC, EF } from './mapdata';
import type { Surfaces } from './surfaces';

function masonryTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!, r = rng(3);
  g.fillStyle = '#d6cbb4';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 4; x++) {
      const v = 175 + r() * 60;
      g.fillStyle = `rgb(${v},${v * 0.94},${v * 0.82})`;
      g.fillRect(x * 64 + (y % 2 ? 32 : 0) - 32 * (y % 2 && x === 3 ? 0 : 0), y * 32, 62, 30);
      if (y % 2 && x === 3) g.fillRect(0, y * 32, 30, 30);
      for (let k = 0; k < 14; k++) (g.fillStyle = `rgba(60,48,30,${r() * 0.12})`), g.fillRect(x * 64 + r() * 60, y * 32 + r() * 28, 5, 4);
    }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface Landmark { id: string; name: string; hu: string; x: number; z: number; r: number; info: string; photo?: boolean; view?: boolean }

/** Named places used by discovery, photography, GPS and missions. Coordinates come from OSM. */
export const LANDMARKS: Landmark[] = [
  { id: 'viaduct', name: 'Biatorbágy Viaduct', hu: 'Biatorbágyi vasúti viadukt', x: 690, z: 276, r: 90, photo: true, info: 'Twin railway bridges over the Füzes valley: the first was built in 1883–84, its neighbour opened in 1898. Trains moved to a new line decades ago and today the northern bridge carries walkers and cyclists. A memorial remembers the victims of the 1931 bombing.' },
  { id: 'foter', name: 'Fő tér', hu: 'Fő tér', x: 0, z: 5, r: 45, photo: true, info: 'The modern main square between Bia and Torbágy with the town hall, the clinic and the culture house around it.' },
  { id: 'castle', name: 'Sándor–Metternich Castle', hu: 'Sándor–Metternich-kastély', x: -1250, z: 968, r: 60, photo: true, info: 'The stately home of the Sándor and later Metternich families, now used by the primary school.' },
  { id: 'szily', name: 'Szily–Fáy Castle', hu: 'Szily–Fáy-kastély', x: -869, z: 1309, r: 55, photo: true, info: 'A baroque country house from the first half of the 18th century.' },
  { id: 'station', name: 'Railway Station', hu: 'Biatorbágy vasútállomás', x: 822, z: -655, r: 60, info: 'On the main line between Budapest and Hegyeshalom.' },
  { id: 'nyakasko', name: 'Nyakas-kő', hu: 'Nyakas-kő', x: 468, z: 2698, r: 40, photo: true, view: true, info: 'The “necked stone”: wind has worn the rock thin below its head. 206 m above sea level with a view over the whole valley.' },
  { id: 'madarszirt', name: 'Madárszirt', hu: 'Madár-szirt', x: 522, z: 2531, r: 35, photo: true, view: true, info: 'The “bird cliff”, a limestone crag above the Benta valley.' },
  { id: 'szazlepcso', name: 'Százlépcső viewpoint', hu: 'Százlépcső kilátás', x: 637, z: 2341, r: 28, view: true, info: 'The top of the “hundred steps”.' },
  { id: 'kaptarkovek', name: 'Kaptárkövek', hu: 'Kő-hegyi kaptárkövek', x: 2235, z: 1616, r: 45, photo: true, view: true, info: 'Protected “beehive stones”: rock faces with small carved niches whose original purpose is still debated.' },
  { id: 'biaito', name: 'Biai Fish Lake', hu: 'Biai halastó', x: -1190, z: 1420, r: 90, photo: true, info: 'A chain of large fish ponds west of Bia, a paradise for water birds.' },
  { id: 'pecato', name: 'Peca-tó', hu: 'Peca-tó', x: -619, z: 4014, r: 60, photo: true, info: 'The anglers’ lake among the holiday houses in the south of the municipality.' },
  { id: 'iharos', name: 'Iharos', hu: 'Iharos-völgy', x: 1449, z: 1000, r: 90, info: 'A wooded valley with sports ground, camp site and trails leading up to the Iharos hill.' },
  { id: 'iharoshegy', name: 'Iharos Hill', hu: 'Iharos-hegy (334 m)', x: 1740, z: 2055, r: 45, view: true, info: 'One of the highest points of the forest east of the town.' },
  { id: 'katalin', name: 'Katalin Hill', hu: 'Katalin-hegy (345 m)', x: 2120, z: -1668, r: 60, view: true, photo: true, info: 'The highest hill of the municipality, crowned by a transmitter mast.' },
  { id: 'fuzes', name: 'Füzes Creek Park', hu: 'Füzes-patak', x: 520, z: 60, r: 45, info: 'The Füzes creek runs from Páty through Torbágy, under the viaduct and on towards Sóskút.' },
  { id: 'juhasz', name: 'Juhász Ferenc Culture House', hu: 'Juhász Ferenc Művelődési Központ', x: 94, z: 84, r: 32, photo: true, info: 'Concerts, theatre, clubs and exhibitions, named after the poet Ferenc Juhász who was born in Bia.' },
  { id: 'refbia', name: 'Reformed Church of Bia', hu: 'Biai református templom', x: -947, z: 1254, r: 34, photo: true, info: 'The Protestant church in the old centre of Bia.' },
  { id: 'annat', name: 'St Anne Church', hu: 'Szent Anna-templom', x: -1163, z: 1033, r: 34, photo: true, info: 'The Catholic parish church of Bia next to Szentháromság tér.' },
  { id: 'katbt', name: 'Church of the Holy Name of Mary', hu: 'Szűz Mária neve templom', x: 494, z: -527, r: 34, photo: true, info: 'The Catholic church of Torbágy, the village founded by German settlers.' },
  { id: 'reftorb', name: 'Reformed Church of Torbágy', hu: 'Torbágyi református templom', x: 446, z: -346, r: 28, photo: true, info: 'A small church on Fő utca.' },
  { id: 'calvary', name: 'Old Calvary', hu: 'Régi Kálvária', x: 1181, z: -1480, r: 60, photo: true, view: true, info: 'Stations of the cross climb the hill above the motorway.' },
  { id: 'kozephegy', name: 'Közép Hill viewpoint', hu: 'Közép-hegyi kilátás', x: 1834, z: 1293, r: 32, view: true, info: 'A clearing with a view back to the town.' },
  { id: 'missile', name: 'Abandoned missile base', hu: 'Volt légvédelmi rakétabázis', x: 1735, z: 2250, r: 110, photo: true, info: 'Overgrown bunkers and watch towers of a Cold War air-defence battery in the forest.' },
  { id: 'cave', name: 'Szilikózis Cave', hu: 'Szilikózis-barlang', x: -32, z: 3271, r: 30, info: 'One of several small caves in the old quarry cliffs.' },
  { id: 'spring', name: 'Madár Spring', hu: 'Madár-forrás', x: 1658, z: 503, r: 22, info: 'A forest spring at the edge of Iharos.' },
  { id: 'sasfeszek', name: 'Sasfészek Lake', hu: 'Sasfészek-tó', x: -660, z: -2170, r: 60, info: 'A small lake at the logistics park by the M1.' },
  { id: 'industrial', name: 'Industrial and retail park', hu: 'Ipari és kereskedelmi terület', x: 1500, z: -260, r: 160, info: 'Warehouses, factories and shops along the M1 motorway.' },
];

export class Landmarks {
  group = new THREE.Group();
  stone: THREE.MeshStandardMaterial;
  plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.45 });
  rock: THREE.MeshStandardMaterial;
  clocks: { x: number; y: number; z: number }[] = [];
  platform = { ax: 795, az: -718.5, bx: 863, bz: -597.5, w: 6.6 };

  constructor(private map: MapData, private surf: Surfaces, private bld: Buildings) {
    this.stone = new THREE.MeshStandardMaterial({ map: masonryTexture(), vertexColors: true, roughness: 0.95 });
    this.rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  }

  build() {
    this.viaduct();
    this.churches();
    this.castles();
    this.station();
    this.rocks();
    this.towers();
    this.statues();
  }
  private add(...m: THREE.Object3D[]) {
    for (const o of m) this.group.add(o);
  }

  // ------------------------------------------------------------------------------------------ viaduct
  private viaduct() {
    const v = this.map.f.viaduct, Y = v.level;
    const st = new Kit(true), ir = new Kit(), deckK = new Kit();
    v.decks.forEach((d, k) => {
      const P = d.map(([x, z]) => V(x / 10, Y, z / 10)), open = k === 0;
      const A = P[1], B = P[2], dir = B.clone().sub(A).normalize(), right = V(-dir.z, 0, dir.x), ang = Math.atan2(-dir.z, dir.x), HW = 2.9;
      const at = (s: number, y: number, o: number) => A.clone().addScaledVector(dir, s).addScaledVector(right, o).setY(y);
      const L = A.distanceTo(B);
      // --- masonry abutments with two vaults each
      for (const [e, inner] of [[P[0], A], [P[3], B]] as [THREE.Vector3, THREE.Vector3][]) {
        const len = e.distanceTo(inner), out = e.clone().sub(inner).normalize();
        const g0 = Math.min(this.map.height(inner.x, inner.z), this.map.height((e.x + inner.x) / 2, (e.z + inner.z) / 2)) - 3;
        const sh = new THREE.Shape(), top = Y - 0.55;
        sh.moveTo(-1.6, g0);
        sh.lineTo(-1.6, top);
        sh.lineTo(len + 3, top);
        sh.lineTo(len + 3, g0);
        sh.closePath();
        const w = Math.min(8.4, (len - 3.2) / 2 - 0.6);
        for (const c of [1.6 + w / 2, 1.6 + w * 1.5 + 1.8]) {
          const h = new THREE.Path(), spring = top - 2.4 - w / 2;
          const floor = Math.max(g0 + 0.2, this.map.height(inner.x + out.x * c, inner.z + out.z * c) - 1.2);
          if (spring - floor < 0.8) continue;
          h.moveTo(c - w / 2, floor);
          h.lineTo(c - w / 2, spring);
          h.absarc(c, spring, w / 2, Math.PI, 0, true);
          h.lineTo(c + w / 2, floor);
          h.closePath();
          sh.holes.push(h);
        }
        const g = new THREE.ExtrudeGeometry(sh, { depth: HW * 2 + 1, bevelEnabled: false, curveSegments: 14 });
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4.2, uv.getY(i) / 4.2);
        const m = new THREE.Matrix4().makeBasis(out, V(0, 1, 0), V(-out.z, 0, out.x));
        m.setPosition(inner.x + out.z * (HW + 0.5), 0, inner.z - out.x * (HW + 0.5));
        st.add(g, 0xd8ccb2, m);
        // cornice
        const mid = inner.clone().addScaledVector(out, (len + 1.4) / 2);
        st.box(mid.x, Y - 0.42, mid.z, len + 4.8, 0.36, HW * 2 + 1.7, 0xe6dcc6, ang);
        // solid parts for the player: the four faces of the piers
        for (const c of [-1, 1]) {
          const ox = -out.z * (HW + 0.5) * c, oz = out.x * (HW + 0.5) * c;
          for (const [s0, s1] of [[-1.6, 1.6], [1.6 + w, 3.4 + w], [3.4 + 2 * w, len + 3]]) if (s1 > s0) this.surf.addSeg(inner.x + out.x * s0 + ox, inner.z + out.z * s0 + oz, inner.x + out.x * s1 + ox, inner.z + out.z * s1 + oz, g0, Y - 0.6, 0.1);
        }
        for (const s of [-1.6, 1.6, 1.6 + w, 3.4 + w, 3.4 + 2 * w]) this.surf.addSeg(inner.x + out.x * s - out.z * (HW + 0.5), inner.z + out.z * s + out.x * (HW + 0.5), inner.x + out.x * s + out.z * (HW + 0.5), inner.z + out.z * s - out.x * (HW + 0.5), g0, Y - 0.6, 0.1);
      }
      // --- central pier
      const c = at(L / 2, 0, 0), gy = this.map.height(c.x, c.z) - 2, bot = Y - 4.35;
      const pier = new THREE.CylinderGeometry(1, 1.22, bot - gy, 4, 1);
      pier.rotateY(Math.PI / 4);
      pier.scale(1.55 * 1.414, 1, 3.3 * 1.414);
      const pu = pier.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < pu.count; i++) pu.setXY(i, pu.getX(i) * 4, (pu.getY(i) * (bot - gy)) / 4.2);
      st.add(pier, 0xd2c5a8, new THREE.Matrix4().makeRotationY(ang).setPosition(c.x, (bot + gy) / 2, c.z));
      st.box(c.x, bot - 0.35, c.z, 4.1, 0.7, 7.9, 0xe6dcc6, ang);
      st.box(c.x, bot + 0.15, c.z, 3.4, 0.4, 7.0, 0xd8ccb2, ang);
      for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const hx = 1.9, hz = 3.9, p1 = a ? at(L / 2 + a * hx, 0, -hz) : at(L / 2 - hx, 0, b * hz), p2 = a ? at(L / 2 + a * hx, 0, hz) : at(L / 2 + hx, 0, b * hz);
        this.surf.addSeg(p1.x, p1.z, p2.x, p2.z, gy, bot, 0.1);
      }
      // --- two simply supported, parallel chord post trusses per bridge
      const col = open ? 0x5b6a5e : 0x6a5a4c, y0 = Y - 4.0, y1 = Y + 1.15;
      for (let sp = 0; sp < 2; sp++) {
        const s0 = sp * (L / 2) + 0.4, s1 = (sp + 1) * (L / 2) - 0.4, N = 10, dl = (s1 - s0) / N;
        for (const o of [-HW, HW]) {
          ir.beam(at(s0, y0, o), at(s1, y0, o), 0.42, 0.42, col);
          ir.beam(at(s0, y1, o), at(s1, y1, o), 0.42, 0.34, col);
          for (let i = 0; i <= N; i++) {
            const s = s0 + i * dl;
            ir.beam(at(s, y0, o), at(s, y1, o), 0.24, 0.3, col);
            if (i < N) {
              const up = i < N / 2;
              ir.beam(at(s, up ? y1 : y0, o), at(s + dl, up ? y0 : y1, o), 0.14, 0.2, col);
              ir.beam(at(s, up ? y0 : y1, o), at(s + dl, up ? y1 : y0, o), 0.08, 0.12, col);
            }
          }
        }
        for (let i = 0; i <= N; i++) {
          const s = s0 + i * dl;
          ir.beam(at(s, Y - 0.62, -HW), at(s, Y - 0.62, HW), 0.24, 0.5, col);
          ir.beam(at(s, y0, -HW), at(s, y0, HW), 0.18, 0.22, col);
          if (i < N) ir.beam(at(s, y0, i % 2 ? HW : -HW), at(s + dl, y0, i % 2 ? -HW : HW), 0.1, 0.12, col);
        }
        for (const o of [-1.1, 1.1]) ir.beam(at(s0, Y - 0.45, o), at(s1, Y - 0.45, o), 0.2, 0.36, col);
      }
      // --- deck, railings, collision
      const E0 = P[0], E3 = P[3];
      const path = [E0, A, B, E3];
      for (let i = 0; i < 3; i++) {
        const a = path[i], b = path[i + 1], n = Math.max(1, Math.round(a.distanceTo(b) / (open ? 4 : 1.1)));
        for (let j = 0; j < n; j++) {
          if (!open && i === 1 && hash2(j, 5) < 0.1) continue; // the southern bridge misses a few planks
          const p = a.clone().lerp(b, (j + 0.5) / n), l = a.distanceTo(b) / n;
          deckK.box(p.x, Y - 0.13, p.z, l - (open ? 0.03 : 0.14), 0.18, i === 1 ? HW * 2 - 0.45 : HW * 2 + 0.8, open ? (j % 2 ? 0x8d8f8c : 0x858785) : 0x6d5a44, Math.atan2(-(b.z - a.z), b.x - a.x));
        }
        this.surf.addStrip(a.x, Y - 0.04, a.z, b.x, Y - 0.04, b.z, HW);
        const l = a.distanceTo(b), nx = (-(b.z - a.z) / l) * (HW - 0.25), nz = ((b.x - a.x) / l) * (HW - 0.25);
        for (const s of [-1, 1]) {
          this.surf.addSeg(a.x + nx * s, a.z + nz * s, b.x + nx * s, b.z + nz * s, Y - 0.5, Y + 1.3, 0.08);
          const q = (t: number, y: number) => V(a.x + (b.x - a.x) * t + nx * s, y, a.z + (b.z - a.z) * t + nz * s);
          for (const y of [0.35, 0.72, 1.12]) ir.beam(q(0, Y + y), q(1, Y + y), 0.05, 0.05, 0x3f4a45);
          const m = Math.round(l / 2.1);
          for (let j = 0; j <= m; j++) ir.beam(q(j / m, Y - 0.1), q(j / m, Y + 1.14), 0.06, 0.06, 0x3f4a45);
        }
      }
      // ramps from the deck ends down to the old formation
      for (const [e, inn] of [[E0, A], [E3, B]]) {
        const o = e.clone().sub(inn).normalize(), end = e.clone().addScaledVector(o, 24), yy = this.map.height(end.x, end.z);
        this.surf.addStrip(e.x, Y - 0.04, e.z, end.x, yy, end.z, HW);
        const n = 8;
        for (let i = 0; i < n; i++) {
          const p = e.clone().lerp(end, (i + 0.5) / n), y = Y - 0.04 + (yy - Y) * ((i + 0.5) / n);
          deckK.box(p.x, y - 1.55, p.z, 3.1, 3.1, HW * 2, 0x8f8878, Math.atan2(-o.z, o.x), Math.atan2(yy - Y, 24) * 1);
        }
        if (!open) { // the southern bridge is closed
          const r = V(-o.z, 0, o.x), a = e.clone().addScaledVector(r, -HW), b = e.clone().addScaledVector(r, HW);
          this.surf.addSeg(a.x, a.z, b.x, b.z, Y - 1, Y + 2.2, 0.1);
          for (let i = 0; i <= 14; i++) { const p = a.clone().lerp(b, i / 14); ir.beam(p.clone().setY(Y - 0.1), p.clone().setY(Y + 2.1), 0.05, 0.05, 0x7a3a2a); }
          for (const y of [0.2, 1.1, 2.0]) ir.beam(a.clone().setY(Y + y), b.clone().setY(Y + y), 0.06, 0.06, 0x7a3a2a);
        }
      }
    });
    // small memorial at the western end of the walkway
    const mx = 618, mz = 291, my = this.map.height(mx, mz);
    st.box(mx, my + 0.9, mz, 1.5, 1.9, 0.35, 0xcdbf9f, 0.5);
    st.box(mx, my + 0.1, mz, 2.2, 0.4, 1.0, 0xbfb193, 0.5);
    this.surf.addCircle(mx, mz, 0.9, my - 1, my + 2);
    this.add(st.mesh(this.stone), ir.mesh(this.metal), deckK.mesh(this.plain));
  }

  // ------------------------------------------------------------------------------------------ churches
  private churches() {
    const k = new Kit(), wall = new Kit();
    const defs: { poi: string; h: number; spire: 'onion' | 'point'; wall: number; roof: number }[] = [
      { poi: 'Biai református templom', h: 19, spire: 'point', wall: 0xf4efe2, roof: 0x6b4a3c }, { poi: 'Szent Anna-templom', h: 21, spire: 'onion', wall: 0xf1dfae, roof: 0x4f7a6a },
      { poi: 'Szűz Mária neve templom', h: 23, spire: 'onion', wall: 0xf3e6c0, roof: 0x55645f }, { poi: 'Torbágyi református templom', h: 16, spire: 'point', wall: 0xf6f3ea, roof: 0x8c4632 },
      { poi: 'Szent Rozália-kápolna', h: 8.5, spire: 'point', wall: 0xf5eeda, roof: 0x8c4632 }, { poi: 'Sarlós Boldogasszony-kápolna', h: 8, spire: 'onion', wall: 0xf5eeda, roof: 0x55645f },
      { poi: 'Biai temetőkápolna', h: 8, spire: 'point', wall: 0xf5eeda, roof: 0x8c4632 }, { poi: 'Szily-kápolna', h: 9, spire: 'point', wall: 0xe8dcc0, roof: 0x7a4636 },
    ];
    for (const d of defs) {
      const poi = this.map.pois.find((p) => p.name === d.poi);
      if (!poi || poi.building < 0) continue;
      const b = this.map.buildings[poi.building], small = d.h < 12;
      // the tower stands over the small square bay if the footprint has one, else at the gable end furthest from the apse
      let tx = b.doorX, tz = b.doorZ, s = small ? 1.7 : 4.6;
      const R = b.rects;
      const sq = R.slice(1).filter((r) => Math.min(r.w, r.d) > 2.6 && Math.max(r.w, r.d) < 9).sort((a, c) => Math.abs(a.w - a.d) - Math.abs(c.w - c.d))[0];
      if (sq && !small) (tx = sq.x), (tz = sq.z), (s = Math.min(6, Math.max(4, Math.min(sq.w, sq.d))));
      else if (R[0]) {
        const r = R[0], al = r.w >= r.d, L = (al ? r.w : r.d) / 2 - s / 2 - (small ? 0.4 : 0), ca = Math.cos(b.roofAngle), sa = Math.sin(b.roofAngle), ux = al ? ca : -sa, uz = al ? sa : ca;
        const e = (t: number) => [r.x + ux * L * t, r.z + uz * L * t], p1 = e(1), p2 = e(-1);
        // apse = end with more footprint vertices around it
        const cnt = (q: number[]) => { let n = 0; for (let i = 0; i < b.poly.length; i += 2) if (Math.hypot(b.poly[i] - q[0], b.poly[i + 1] - q[1]) < 7) n++; return n; };
        const c1 = cnt(p1), c2 = cnt(p2), near = Math.hypot(p1[0] - b.doorX, p1[1] - b.doorZ) < Math.hypot(p2[0] - b.doorX, p2[1] - b.doorZ);
        [tx, tz] = c1 < c2 ? p1 : c2 < c1 ? p2 : near ? p1 : p2;
      }
      const y0 = b.base - 1, H = d.h, a = -b.roofAngle, foot = small ? b.base + b.height : y0;
      wall.box(tx, (foot + b.base + H) / 2, tz, s, b.base + H - foot, s, d.wall, a);
      const yt = b.base + H;
      if (!small) {
        for (const q of [0.42, 0.72, 1]) k.box(tx, b.base + H * q - 0.12, tz, s + 0.45, 0.3, s + 0.45, 0xffffff, a);
        for (let i = 0; i < 4; i++) {
          const an = a + (i * Math.PI) / 2, nx = Math.sin(an), nz = Math.cos(an);
          k.box(tx + nx * (s / 2 + 0.01), yt - 2.6, tz + nz * (s / 2 + 0.01), 1.25, 2.5, 0.1, 0x2a2624, an);
          k.add(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 18).rotateX(Math.PI / 2), 0x2a2624, new THREE.Matrix4().makeRotationY(an).setPosition(tx + nx * (s / 2 + 0.01), yt - 1.36, tz + nz * (s / 2 + 0.01)));
          for (let q = 0; q < 5; q++) k.box(tx + nx * (s / 2 + 0.05), yt - 3.6 + q * 0.5, tz + nz * (s / 2 + 0.05), 1.15, 0.09, 0.1, 0x6d5a44, an);
          k.add(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 24).rotateX(Math.PI / 2), 0xf7f5ee, new THREE.Matrix4().makeRotationY(an).setPosition(tx + nx * (s / 2 + 0.05), yt - 5.4, tz + nz * (s / 2 + 0.05)));
          k.box(tx + nx * (s / 2 + 0.12), yt - 5.15, tz + nz * (s / 2 + 0.12), 0.08, 0.6, 0.03, 0x222222, an);
          k.box(tx + nx * (s / 2 + 0.12) + nz * 0.2, yt - 5.4, tz + nz * (s / 2 + 0.12) - nx * 0.2, 0.44, 0.08, 0.03, 0x222222, an);
        }
        this.clocks.push({ x: tx, y: yt - 4, z: tz });
      }
      const r = s * 0.78;
      if (d.spire === 'onion') {
        const u = s / 4.6;
        k.lathe(tx, yt, tz, [[r * 1.05, 0], [r * 1.0, 0.5 * u], [r * 1.02, 1.3 * u], [r * 0.82, 2.4 * u], [r * 0.42, 3.4 * u], [r * 0.3, 3.9 * u], [r * 0.42, 4.6 * u], [r * 0.44, 5.2 * u], [r * 0.22, 6 * u], [r * 0.06, 7 * u], [0.02, 8.4 * u]], d.roof, 16);
        this.cross(k, tx, yt + 8.3 * u, tz, a, small ? 0.7 : 1.5);
      } else {
        const hh = small ? 2.6 : 8.5;
        k.add(new THREE.CylinderGeometry(0.03, r * 1.02, hh, 4, 1).rotateY(Math.PI / 4), d.roof, new THREE.Matrix4().makeRotationY(a).setPosition(tx, yt + hh / 2, tz));
        k.cyl(tx, yt + hh - 0.1, tz, 0.05, 0.03, 0.9, 0xc9a43a, 6);
        if (d.poi.includes('reform')) { // gilded star of the Reformed churches
          for (let i = 0; i < 4; i++) k.box(tx, yt + hh + 1.1, tz, 0.9, 0.12, 0.08, 0xd9b03c, a, (i * Math.PI) / 4);
        } else this.cross(k, tx, yt + hh + 0.6, tz, a, 0.6);
      }
      if (!small) this.surf.addCircle(tx, tz, s * 0.62, y0, yt);
    }
    // the free-standing campanile in the south
    const cx = 1022, cz = 5115, cy = this.map.height(cx, cz);
    wall.box(cx, cy + 5, cz, 2.6, 11, 2.6, 0xe9dfc9);
    k.add(new THREE.CylinderGeometry(0.05, 2.1, 2.4, 4).rotateY(Math.PI / 4), 0x8c4632, new THREE.Matrix4().makeTranslation(cx, cy + 11.7, cz));
    this.surf.addCircle(cx, cz, 1.6, cy - 1, cy + 11);
    this.add(k.mesh(this.plain), wall.mesh(this.plain));
  }
  private cross(k: Kit, x: number, y: number, z: number, a: number, h: number) {
    k.box(x, y + h / 2, z, 0.1, h, 0.1, 0xd9b03c, a);
    k.box(x, y + h * 0.66, z, h * 0.55, 0.1, 0.1, 0xd9b03c, a);
  }

  // ------------------------------------------------------------------------------------------ castles
  private castles() {
    const k = new Kit();
    for (const b of this.map.buildings) {
      if (b.type !== 'castle') continue;
      const nx = Math.sin(b.doorA), nz = Math.cos(b.doorA), ry = b.doorA, top = b.base + b.height, P = (s: number, d: number) => [b.doorX + nz * s + nx * d, b.doorZ - nx * s + nz * d];
      // projecting portal bay with pediment, pilasters and balcony
      const q = (s: number, y: number, d: number, sx: number, sy: number, sz: number, c: number) => { const [x, z] = P(s, d); k.box(x, y, z, sx, sy, sz, c, ry); };
      q(0, b.base + b.height / 2, 0.25, 9, b.height + 0.4, 0.7, 0xf2d592);
      for (const s of [-4.2, -1.9, 1.9, 4.2]) q(s, b.base + b.height / 2, 0.68, 0.55, b.height, 0.25, 0xfbf6e8);
      q(0, top + 0.1, 0.45, 9.9, 0.45, 1.2, 0xfbf6e8);
      const tri = new THREE.Shape();
      tri.moveTo(-4.9, 0);
      tri.lineTo(4.9, 0);
      tri.lineTo(0, 2.3);
      tri.closePath();
      const [px, pz] = P(0, -0.1);
      k.add(new THREE.ExtrudeGeometry(tri, { depth: 1.0, bevelEnabled: false }), 0xf6e2ac, new THREE.Matrix4().makeRotationY(ry).setPosition(px, top + 0.3, pz));
      const [ox, oz] = P(0, 0.95);
      k.add(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 20).rotateX(Math.PI / 2), 0xffffff, new THREE.Matrix4().makeRotationY(ry).setPosition(ox, top + 1.05, oz));
      q(0, b.base + 1.5, 0.66, 2.0, 3.0, 0.16, 0x5a3b26);
      q(0, b.base + 3.05, 0.7, 2.5, 0.3, 0.3, 0xfbf6e8);
      q(0, b.base + 4.35, 1.2, 4.2, 0.22, 1.5, 0xe9e1cd);
      for (let i = -6; i <= 6; i++) q(i * 0.33, b.base + 4.9, 1.9, 0.07, 0.95, 0.07, 0x2c2c2c);
      q(0, b.base + 5.4, 1.9, 4.2, 0.08, 0.1, 0x2c2c2c);
      for (const s of [-2.9, 0, 2.9]) { q(s, b.base + 6.1, 0.62, 1.45, 2.5, 0.14, 0xfbf6e8); q(s, b.base + 6.1, 0.7, 1.05, 2.1, 0.08, 0x2f3d49); }
      for (const s of [-2.9, 2.9]) { q(s, b.base + 2.1, 0.62, 1.45, 2.4, 0.14, 0xfbf6e8); q(s, b.base + 2.1, 0.7, 1.05, 2.0, 0.08, 0x2f3d49); }
      q(0, b.base - 0.1, 1.5, 4.4, 0.4, 2.2, 0xb9b09c);
      // string course + corner quoins along the whole outline
      const p = b.poly, n = p.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
        if (L < 1) continue;
        const an = Math.atan2(-(bz - az), bx - ax);
        for (const y of [b.base + 4.35, top - 0.12]) k.box((ax + bx) / 2, y, (az + bz) / 2, L + 0.3, 0.26, 0.42, 0xfbf6e8, an);
        k.box(ax, b.base + b.height / 2, az, 0.6, b.height, 0.6, 0xfbf6e8, an);
      }
    }
    this.add(k.mesh(this.plain));
  }

  // ------------------------------------------------------------------------------------------ station
  private station() {
    const k = new Kit(), p = this.platform, L = Math.hypot(p.bx - p.ax, p.bz - p.az), ux = (p.bx - p.ax) / L, uz = (p.bz - p.az) / L, ang = Math.atan2(-uz, ux);
    const y = Math.max(...[0, 0.25, 0.5, 0.75, 1].map((t) => this.map.height(p.ax + (p.bx - p.ax) * t, p.az + (p.bz - p.az) * t))) + 0.55;
    const at = (s: number, o: number) => [p.ax + ux * s - uz * o, p.az + uz * s + ux * o];
    const mid = at(L / 2, 0);
    k.box(mid[0], y - 0.8, mid[1], L, 1.6, p.w, 0xa9a59c, ang);
    for (const o of [-1, 1]) { const q = at(L / 2, o * (p.w / 2 - 0.45)); k.box(q[0], y + 0.012, q[1], L, 0.03, 0.18, 0xe8d25a, ang); }
    this.surf.addStrip(p.ax, y, p.az, p.bx, y, p.bz, p.w / 2);
    for (const e of [0, L]) { const a = at(e, 0), b = at(e + (e ? 7 : -7), 0); this.surf.addStrip(a[0], y, a[1], b[0], this.map.height(b[0], b[1]), b[1], p.w / 2); const c = at(e + (e ? 3 : -3), 0); k.box(c[0], y - 0.9, c[1], 6.6, 1.4, p.w - 0.4, 0x9c988f, ang, e ? -0.09 : 0.09); }
    // canopy
    for (const s of [L * 0.32, L * 0.5, L * 0.68]) {
      for (const d of [-6, 6]) { const c = at(s + d, 0); k.cyl(c[0], y, c[1], 0.13, 0.11, 3.3, 0x37506b, 10); this.surf.addCircle(c[0], c[1], 0.16, y - 1, y + 3); }
      const c = at(s, 0);
      for (const o of [-1, 1]) { const q = at(s, o * 1.45); k.box(q[0], y + 3.42, q[1], 17, 0.12, 3.0, 0x44627f, ang, 0, o * 0.13); }
      k.box(c[0], y + 2.75, c[1], 3.4, 0.55, 0.1, 0x1d4f91, ang);
      const b = at(s + 2.5, 0);
      k.box(b[0], y + 0.46, b[1], 1.9, 0.07, 0.5, 0x7a5636, ang);
      k.box(b[0], y + 0.22, b[1], 1.6, 0.44, 0.1, 0x3c3c3c, ang);
    }
    this.add(k.mesh(this.plain));
    // name boards
    const sign = textPlane('Biatorbágy', 3.2, 0.5, '#1d4f91', '#ffffff');
    for (const s of [L * 0.32, L * 0.5, L * 0.68]) for (const f of [0, Math.PI]) {
      const c = at(s, f ? -0.07 : 0.07), m = sign.clone();
      m.position.set(c[0], y + 2.75, c[1]);
      m.rotation.y = ang + f;
      this.add(m);
    }
  }

  // ------------------------------------------------------------------------------------------ rocks
  private rockGeo(seed: number, sx: number, sy: number, sz: number, detail = 2): G {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, r = rng(seed), o = [r() * 9, r() * 9, r() * 9];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = Math.sin(x * 2.3 + o[0]) * Math.cos(z * 2.1 + o[1]) * 0.16 + Math.sin(y * 5.1 + x * 1.7 + o[2]) * 0.08 + Math.sin(z * 7 + y * 3 + o[0]) * 0.04, q = 1 + n;
      p.setXYZ(i, x * q * sx, Math.max(-0.7, y * q) * sy, z * q * sz);
    }
    g.computeVertexNormals();
    return g;
  }
  private rocks() {
    const k = new Kit(), LIME = [0xb3a27e, 0xa3926e, 0xbdae8c, 0x978665];
    const put = (g: G, x: number, y: number, z: number, c: number, ry = 0) => k.add(g, c, new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
    // Nyakas-kő: broad base, thin eroded neck, overhanging head
    {
      const x = 462, z = 2706, y = this.map.height(x + 7, z);
      put(this.rockGeo(1, 4.2, 2.6, 3.5, 3), x + 1, y - 0.6, z, LIME[1]);
      put(this.rockGeo(2, 1.5, 1.9, 1.35, 3), x + 0.6, y + 2.4, z, LIME[3]);
      put(this.rockGeo(3, 3.1, 1.75, 2.6, 3), x + 0.2, y + 4.9, z, LIME[2], 0.6);
      put(this.rockGeo(4, 1.9, 0.9, 1.6, 2), x - 0.3, y + 6.4, z + 0.2, LIME[0], 1.2);
      this.surf.addCircle(x + 0.8, z, 3.4, y - 6, y + 7);
    }
    // Madárszirt: a comb of crags along the edge
    for (let i = 0; i < 9; i++) {
      const t = i / 8, x = 512 + 16 * t + 3 * Math.sin(i * 2.4), z = 2512 + 46 * t, y = this.map.height(x, z), h = 2.2 + 3.4 * hash2(i, 4);
      put(this.rockGeo(20 + i, 2.6 + hash2(i, 1), h, 2.3 + hash2(i, 2)), x - 5, y, z, LIME[i % 4], i);
      this.surf.addCircle(x - 5, z, 2.3, y - 6, y + h);
    }
    // Kaptárkövek: cones with carved niches
    const cones: [number, number, number][] = [[2235, 1616, 5.4], [2229, 1609, 3.8], [2241, 1623, 4.4], [2225, 1596, 6], [2221, 1592, 3.4], [2247, 1631, 3], [2219, 1604, 2.6]];
    cones.forEach(([x, z, h], i) => {
      const y = this.map.height(x, z) - 0.5, r = h * 0.52, g = new THREE.CylinderGeometry(r * 0.22, r, h, 14, 7), p = g.attributes.position;
      for (let q = 0; q < p.count; q++) { const a = p.getX(q), b = p.getY(q), c = p.getZ(q), n = 1 + 0.13 * Math.sin(a * 2.3 + b * 1.4 + i) + 0.1 * Math.sin(c * 3.1 - b * 2.2); p.setXYZ(q, a * n, b, c * n); }
      g.computeVertexNormals();
      put(g, x, y + h / 2, z, LIME[i % 3]);
      put(this.rockGeo(60 + i, r * 0.5, r * 0.3, r * 0.45, 1), x, y + h, z, LIME[2]);
      for (let q = 0; q < 5; q++) {
        const a = -0.9 + q * 0.62 + hash2(i, q) * 0.3, t = 0.28 + hash2(q, i) * 0.4, rr = r * (1 - 0.78 * t) * 0.99;
        k.box(x + Math.sin(a) * rr, y + h * t, z + Math.cos(a) * rr, 0.34, 0.56, 0.22, 0x3f3426, a, 0, -0.42);
        k.box(x + Math.sin(a) * (rr + 0.03), y + h * t, z + Math.cos(a) * (rr + 0.03), 0.48, 0.7, 0.12, 0x85754f, a, 0, -0.42);
      }
      this.surf.addCircle(x, z, r * 0.85, y - 1, y + h * 0.7);
    });
    // boulders and ledges along every mapped cliff
    let s = 100;
    for (const c of this.map.f.cliffs) {
      const p = c.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i] / 10, az = p[i + 1] / 10, dx = p[i + 2] / 10 - ax, dz = p[i + 3] / 10 - az, L = Math.hypot(dx, dz), n = Math.max(1, Math.round(L / 4.5));
        for (let j = 0; j < n; j++) {
          s++;
          const t = (j + hash2(s, 1)) / n, o = (hash2(s, 2) - 0.5) * 5, x = ax + dx * t - (dz / (L || 1)) * o, z = az + dz * t + (dx / (L || 1)) * o, q = 0.8 + hash2(s, 3) * 1.7;
          put(this.rockGeo(s, q * 1.3, q * (0.7 + hash2(s, 4) * 0.9), q, 1), x, this.map.height(x, z) - q * 0.2, z, LIME[s % 4], s);
          if (q > 1.6) this.surf.addCircle(x, z, q * 0.8, this.map.height(x, z) - 2, this.map.height(x, z) + q);
        }
      }
    }
    for (const q of this.map.f.stones) { const x = q[0] / 10, z = q[1] / 10; s++; put(this.rockGeo(s, 1.4, 1.2, 1.1, 1), x, this.map.height(x, z), z, LIME[s % 4]); }
    // cave mouths
    for (const c of this.map.pois.filter((p) => p.kind === 'cave_entrance')) {
      const y = this.map.height(c.x, c.z);
      for (let i = 0; i < 6; i++) { const a = (i / 5) * Math.PI; put(this.rockGeo(300 + i, 1.0, 0.9, 1.1, 1), c.x + Math.cos(a) * 1.7, y + Math.sin(a) * 2.1, c.z, LIME[i % 4], i); }
      k.box(c.x, y + 0.9, c.z - 0.3, 2.6, 2.4, 0.8, 0x12100e);
    }
    this.add(k.mesh(this.rock));
  }

  // ------------------------------------------------------------------------------------------ towers + masts
  private towers() {
    const k = new Kit(), w = new Kit();
    const lattice = (x: number, z: number, h: number, base: number, red = true) => {
      const y = this.map.height(x, z), n = Math.round(h / 4);
      const c = (i: number, q: number) => { const t = i / n, r = base * (1 - 0.8 * t); return V(x + [-r, r, r, -r][q], y + h * t, z + [-r, -r, r, r][q]); };
      for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) {
        const col = red && Math.floor(i / 2) % 2 ? 0xc84a3a : 0xd8dadb;
        k.beam(c(i, q), c(i + 1, q), 0.16, 0.16, col);
        k.beam(c(i, q), c(i + 1, (q + 1) % 4), 0.08, 0.08, col);
        k.beam(c(i, q), c(i, (q + 1) % 4), 0.08, 0.08, col);
      }
      for (let i = 0; i < 6; i++) k.box(x + Math.cos(i * 1.05) * 0.9, y + h - 1 - (i % 3) * 2.2, z + Math.sin(i * 1.05) * 0.9, 0.35, 1.8, 0.35, 0xe8eaec);
      this.surf.addCircle(x, z, base + 0.2, y - 1, y + 6);
    };
    lattice(2154, -1414, 46, 2.6);
    lattice(-160, 3523, 36, 1.9);
    lattice(-1727, 2380, 36, 1.9);
    lattice(1032, 1002, 30, 1.5);
    lattice(4691, 3544, 32, 1.6);
    lattice(4989, 3621, 30, 1.5);
    lattice(828, -580, 24, 0.9, false);
    // rusty watch towers of the missile base
    for (const [x, z] of [[1750, 2487], [1878, 2445], [1599, 2154], [1862, 2250], [2189, 5474]]) {
      const y = this.map.height(x, z), h = 7;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam(V(x + a * 1.5, y - 0.5, z + b * 1.5), V(x + a * 1.1, y + h, z + b * 1.1), 0.16, 0.16, 0x6b4c3a);
      for (const q of [2.2, 4.4]) for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) k.beam(V(x + a * 1.35, y + q, z + b * 1.35), V(x + c * 1.35, y + q, z + d * 1.35), 0.08, 0.08, 0x6b4c3a);
      w.box(x, y + h, z, 3, 0.2, 3, 0x7d6c58);
      for (const [a, b, sx, sz] of [[0, -1.4, 2.8, 0.1], [0, 1.4, 2.8, 0.1], [-1.4, 0, 0.1, 2.8], [1.4, 0, 0.1, 2.8]]) w.box(x + a, y + h + 0.6, z + b, sx, 1.1, sz, 0x8a7c66);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.box(x + a * 1.35, y + h + 1.2, z + b * 1.35, 0.12, 2.4, 0.12, 0x6d5b48);
      w.box(x, y + h + 2.45, z, 3.5, 0.14, 3.5, 0x6a5f52, 0, 0.05);
      this.surf.addCircle(x, z, 1.9, y - 1, y + 5);
    }
    // observation tower in Iharos and the little water tower in the south-west
    {
      const x = -3981, z = 5101, y = this.map.height(x, z);
      w.cyl(x, y, z, 0.9, 0.9, 22, 0xd4d6d6, 14);
      w.lathe(x, y + 21, z, [[0.9, 0], [3.2, 2.4], [3.6, 4], [3.2, 5.4], [0.05, 6.6]], 0xdfe2e4, 20);
      this.surf.addCircle(x, z, 1, y - 1, y + 20);
    }
    {
      const x = 1742, z = 869, y = this.map.height(x, z), h = 9;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.beam(V(x + a * 2, y - 0.5, z + b * 2), V(x + a * 1.5, y + h + 2.6, z + b * 1.5), 0.24, 0.24, 0x8a6a44);
      for (const q of [3, 6, 9]) w.box(x, y + q, z, 3.7, 0.16, 3.7, 0x9a7a52);
      w.add(new THREE.ConeGeometry(3.1, 1.6, 4).rotateY(Math.PI / 4), 0x6d4b36, new THREE.Matrix4().makeTranslation(x, y + h + 3.4, z));
      this.surf.addCircle(x, z, 2.3, y - 1, y + 3);
    }
    this.add(k.mesh(this.metal), w.mesh(this.plain));
  }

  // ------------------------------------------------------------------------------------------ statues, memorials
  private statues() {
    const k = new Kit(), ST = 0xc9bfa8;
    const y = (x: number, z: number) => this.map.height(x, z);
    const figure = (x: number, h: number, z: number, s: number, c = ST) => {
      k.cyl(x, h, z, 0.26 * s, 0.16 * s, 1.15 * s, c, 8);
      k.cyl(x, h + 1.0 * s, z, 0.2 * s, 0.12 * s, 0.42 * s, c, 8);
      k.add(new THREE.SphereGeometry(0.13 * s, 10, 8), c, new THREE.Matrix4().makeTranslation(x, h + 1.55 * s, z));
      k.box(x, h + 1.15 * s, z + 0.12 * s, 0.55 * s, 0.13 * s, 0.13 * s, c, 0, 0.5);
    };
    { // Holy Trinity column, Szentháromság tér
      const x = -1173, z = 977, g = y(x, z);
      for (const [i, s] of [[0, 3.4], [1, 2.7], [2, 2.0]]) k.box(x, g + 0.18 + i * 0.32, z, s, 0.36, s, 0xbdb29a);
      k.box(x, g + 1.8, z, 1.15, 1.7, 1.15, ST);
      k.cyl(x, g + 2.6, z, 0.36, 0.28, 3.6, ST, 14);
      k.box(x, g + 6.3, z, 0.9, 0.3, 0.9, ST);
      figure(x - 0.18, g + 6.45, z, 0.75);
      figure(x + 0.2, g + 6.45, z, 0.75);
      for (let i = 0; i < 8; i++) k.box(x, g + 8.0, z, 1.0, 0.05, 0.05, 0xd9b03c, 0, (i * Math.PI) / 8);
      for (const [a, b] of [[-1, -1], [1, 1]]) figure(x + a * 0.95, g + 1.0, z + b * 0.95, 0.8);
      this.surf.addCircle(x, z, 1.7, g - 1, g + 6);
    }
    { // Torbágy Trinity statue
      const x = 468, z = -520, g = y(x, z);
      k.box(x, g + 0.9, z, 1.1, 1.9, 1.1, ST);
      figure(x, g + 1.85, z, 1.1);
      this.surf.addCircle(x, z, 0.9, g - 1, g + 3);
    }
    // stone lions at the Peca-tó side road
    for (const [x, z, a] of [[-730, 3802, 1.2], [-721, 3866, 1.6], [-728, 3846, 1.4], [-727, 3851, 1.4]]) {
      const g = y(x, z), F = (d: number, h: number, s: number) => [x + Math.sin(a) * d + Math.cos(a) * s, g + h, z + Math.cos(a) * d - Math.sin(a) * s];
      k.box(x, g + 0.35, z, 0.8, 0.8, 1.5, 0xb5ab95, a);
      const b = F(-0.05, 1.05, 0);
      k.add(new THREE.SphereGeometry(0.36, 10, 8).scale(0.8, 0.85, 1.5), ST, new THREE.Matrix4().makeRotationY(a).setPosition(b[0], b[1], b[2]));
      const h = F(0.5, 1.48, 0);
      k.add(new THREE.SphereGeometry(0.33, 10, 8), 0xb9a988, new THREE.Matrix4().makeTranslation(h[0], h[1], h[2]));
      const sn = F(0.78, 1.42, 0);
      k.box(sn[0], sn[1], sn[2], 0.24, 0.22, 0.24, ST, a);
      for (const s of [-0.17, 0.17]) { const l = F(0.5, 0.9, s); k.box(l[0], l[1], l[2], 0.16, 0.6, 0.2, ST, a); }
      this.surf.addCircle(x, z, 0.8, g - 1, g + 1.8);
    }
    // memorials + flag poles
    for (const p of this.map.pois) {
      if (p.kind !== 'memorial') continue;
      const g = y(p.x, p.z), flag = /zászló/.test(p.name);
      if (flag) {
        k.box(p.x, g + 0.3, p.z, 1.6, 0.7, 1.6, 0xb5ab95);
        k.cyl(p.x, g, p.z, 0.06, 0.04, 9, 0xe8e8e8, 8);
        for (const [i, c] of [[0, 0xc8102e], [1, 0xffffff], [2, 0x3a7a4a]]) k.box(p.x + 0.85, g + 8.6 - i * 0.36, p.z, 1.6, 0.36, 0.03, c);
      } else if (/kereszt/i.test(p.name)) {
        k.box(p.x, g + 1.7, p.z, 0.18, 3.6, 0.18, 0x6a4a30);
        for (const [h, w] of [[2.5, 1.3], [3.0, 0.8]]) k.box(p.x, g + h, p.z, w, 0.16, 0.16, 0x6a4a30);
      } else {
        k.box(p.x, g + 0.15, p.z, 1.9, 0.4, 1.9, 0xa89d86);
        k.box(p.x, g + 1.2, p.z, 0.95, 2.1, 0.7, ST);
        if (hash2(Math.round(p.x), Math.round(p.z)) < 0.5) figure(p.x, g + 2.25, p.z, 0.9, 0x7a7466);
        else k.add(new THREE.ConeGeometry(0.62, 0.8, 4).rotateY(Math.PI / 4), ST, new THREE.Matrix4().makeTranslation(p.x, g + 2.65, p.z));
      }
      this.surf.addCircle(p.x, p.z, 0.75, g - 1, g + 2.2);
    }
    { // millennium stele
      const x = 172, z = 2511, g = y(x, z);
      k.cyl(x, g, z, 0.55, 0.28, 3.6, 0xc6baa0, 4);
      this.surf.addCircle(x, z, 0.6, g - 1, g + 3);
    }
    { // the retired aircraft on show near the old airfield: a small business jet
      const x = -2883, z = 1977, g = y(x, z);
      k.add(new THREE.CylinderGeometry(0.75, 0.75, 9, 16).rotateZ(Math.PI / 2), 0xf2f3f4, new THREE.Matrix4().makeTranslation(x, g + 1.9, z));
      k.add(new THREE.ConeGeometry(0.75, 2.4, 16).rotateZ(-Math.PI / 2), 0xf2f3f4, new THREE.Matrix4().makeTranslation(x + 5.7, g + 1.85, z));
      k.add(new THREE.ConeGeometry(0.75, 3, 16).rotateZ(Math.PI / 2), 0xf2f3f4, new THREE.Matrix4().makeTranslation(x - 6, g + 2.0, z));
      k.box(x - 0.6, g + 1.5, z, 1.9, 0.14, 13.4, 0xe4e6e8);
      k.box(x - 6.4, g + 3.5, z, 1.6, 2.6, 0.14, 0x2f5a94);
      k.box(x - 6.8, g + 4.3, z, 1.1, 0.1, 4.6, 0xe4e6e8);
      for (const s of [-1.25, 1.25]) k.add(new THREE.CylinderGeometry(0.4, 0.36, 2.3, 12).rotateZ(Math.PI / 2), 0xd4d7da, new THREE.Matrix4().makeTranslation(x - 3.2, g + 2.4, z + s));
      for (const [a, b] of [[3.5, 0], [-1, 1.6], [-1, -1.6]]) k.cyl(x + a, g, z + b, 0.1, 0.1, 1.5, 0x444444, 8);
      this.surf.addCircle(x, z, 1.2, g - 1, g + 3);
      this.surf.addCircle(x - 4, z, 1.2, g - 1, g + 3);
      this.surf.addCircle(x + 4, z, 1.2, g - 1, g + 3);
    }
    { // the film-set cart in the woods
      const x = 1517, z = -2640, g = y(x, z);
      k.box(x, g + 0.8, z, 1.4, 0.12, 2.8, 0x6d5138, 0.4, 0.14);
      for (const [a, b] of [[-0.8, -0.9], [0.8, 0.9]]) k.add(new THREE.TorusGeometry(0.55, 0.06, 6, 16).rotateY(Math.PI / 2 + 0.4), 0x4d3826, new THREE.Matrix4().makeTranslation(x + a, g + 0.55, z + b));
    }
    this.add(k.mesh(this.plain));
    void this.bld;
  }

  /** Main line tracks through the station, west to east, as polylines for trains. */
  railRoutes(): { x: number; z: number; y: number; s: number }[][] {
    const E = this.map.edges, out: { x: number; z: number; y: number; s: number }[][] = [], used = new Set<number>();
    const main = E.filter((e) => e.cls === RC.rail && e.flags & EF.main);
    const deg = new Map<number, number[]>();
    for (const e of main) for (const n of [e.a, e.b]) deg.set(n, [...(deg.get(n) ?? []), e.id]);
    const starts = [...deg.entries()].filter(([, v]) => v.length === 1).map(([n]) => n).sort((a, b) => this.map.nodes[a].x - this.map.nodes[b].x);
    for (const st of starts) {
      const pts: { x: number; z: number; y: number; s: number }[] = [];
      let n = st, dirx = 0, dirz = 0;
      for (let guard = 0; guard < 400; guard++) {
        let best: number | null = null, bs = -2;
        for (const id of deg.get(n) ?? []) {
          if (used.has(id)) continue;
          const e = E[id], f = e.a === n, p = e.pts, k = p.length;
          const dx = f ? p[2] - p[0] : p[k - 4] - p[k - 2], dz = f ? p[3] - p[1] : p[k - 3] - p[k - 1], l = Math.hypot(dx, dz) || 1, sc = pts.length ? (dx * dirx + dz * dirz) / l : 1;
          if (sc > bs) (bs = sc), (best = id);
        }
        if (best === null || (pts.length && bs < 0.7)) break;
        used.add(best);
        const e = E[best], f = e.a === n, m = e.pts.length / 2;
        for (let i = 0; i < m; i++) {
          const j = f ? i : m - 1 - i, x = e.pts[j * 2], z = e.pts[j * 2 + 1], y = e.deck ? e.deck[j] : this.map.height(x, z) + 0.1;
          const q = pts[pts.length - 1];
          const d = q ? Math.hypot(q.x - x, q.z - z) : 0;
          if (q && d < 0.2) continue;
          // long straights are resampled so that trains follow the height of the track bed
          for (let t = 12, k = q; k && t < d - 4; t += 12) { const u = t / d, xx = k.x + (x - k.x) * u, zz = k.z + (z - k.z) * u; pts.push({ x: xx, z: zz, y: e.deck ? k.y + (y - k.y) * u : this.map.height(xx, zz) + 0.1, s: k.s + t }); }
          pts.push({ x, z, y, s: q ? q.s + d : 0 });
        }
        const a = pts[pts.length - 2], b = pts[pts.length - 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        dirx = (b.x - a.x) / l;
        dirz = (b.z - a.z) / l;
        n = f ? e.b : e.a;
      }
      if (pts.length > 1 && pts[pts.length - 1].s > 6000) out.push(pts);
    }
    return out;
  }
}

