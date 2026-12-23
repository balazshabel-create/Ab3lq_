import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { Cover } from '../../src/world/cover';
import { WorldIndex } from '../../src/world/index';
import { LANDMARKS } from '../../src/world/landmarks';
import { MapData } from '../../src/world/mapdata';
import { Router, routeLength } from '../../src/world/router';

const map = new MapData();
let idx: WorldIndex, router: Router;
const lm = (id: string) => LANDMARKS.find((l) => l.id === id)!;
/** WGS84 to world metres, the projection written into meta.json by the map tool */
const at = (lat: number, lon: number) => { const m = map.meta as any; return { x: (lon - m.lon0) * m.kx, z: -(lat - m.lat0) * m.ky }; };

beforeAll(async () => {
  globalThis.fetch = (async (u: string) => new Response(await readFile(new URL('../../public/' + u.replace('./', ''), import.meta.url)))) as typeof fetch;
  await map.load('./map/', () => {});
  idx = new WorldIndex(map);
  router = new Router(map, idx);
}, 60000);

describe('the map is the real Biatorbágy at 1:1', () => {
  it('covers about 10 by 8 km', () => {
    expect(map.meta.w).toBeGreaterThan(9000);
    expect(map.meta.h).toBeGreaterThan(8000);
    expect(map.buildings.length).toBeGreaterThan(4000);
    expect(map.edges.length).toBeGreaterThan(2000);
  });
  it('one degree has its true length at this latitude', () => {
    const a = at(47.47, 18.82), b = at(47.48, 18.82), c = at(47.47, 18.83);
    expect(Math.abs(b.z - a.z)).toBeCloseTo(1111.9, 0);
    expect(Math.abs(c.x - a.x)).toBeGreaterThan(748);
    expect(Math.abs(c.x - a.x)).toBeLessThan(757);
  });
  it('landmarks stand where they do in reality', () => {
    // main directions everybody in town knows
    expect(lm('viaduct').x).toBeGreaterThan(400); // east of Fő tér
    expect(lm('station').z).toBeLessThan(-400); // in the north
    expect(lm('castle').x).toBeLessThan(-900); // Bia is in the west
    expect(lm('nyakasko').z).toBeGreaterThan(2000); // cliffs in the south
    expect(lm('katalin').z).toBeLessThan(-1200);
  });
  it('street names of both old villages are there', () => {
    const names = new Set(map.edges.map((e) => e.name));
    for (const n of ['Fő utca', 'Szabadság út', 'Baross Gábor utca', 'Viadukt utca', 'Ország út', 'Nagy utca', 'Kolozsvári utca']) expect(names.has(n), n).toBe(true);
  });
  it('hills and valleys have their real height', () => {
    expect(map.height(lm('katalin').x, lm('katalin').z)).toBeGreaterThan(315);
    expect(map.height(lm('iharoshegy').x, lm('iharoshegy').z)).toBeGreaterThan(310);
    const town = map.height(0, 0);
    expect(town).toBeGreaterThan(125);
    expect(town).toBeLessThan(190);
    let lo = 1e9, hi = 0;
    for (let i = 0; i < map.heights.length; i += 7) (lo = Math.min(lo, map.heights[i])), (hi = Math.max(hi, map.heights[i]));
    expect(lo).toBeGreaterThan(90);
    expect(hi).toBeLessThan(400);
  });
  it('the lakes are water and the forests are forest', () => {
    const share = (x: number, z: number, r: number, c: number) => { let n = 0, k = 0; for (let i = -r; i <= r; i += 10) for (let j = -r; j <= r; j += 10) (k++, map.coverAt(x + i, z + j) === c && n++); return n / k; };
    expect(share(-1260, 1640, 60, Cover.water)).toBeGreaterThan(0.6);
    expect(share(lm('pecato').x, lm('pecato').z, 60, Cover.water)).toBeGreaterThan(0.2);
    expect(share(lm('iharoshegy').x, lm('iharoshegy').z, 150, Cover.forest)).toBeGreaterThan(0.5);
  });
});

describe('the street network works', () => {
  const near = (id: string) => ({ x: lm(id).x, z: lm(id).z });
  it.each([['foter', 'station'], ['foter', 'castle'], ['station', 'iharos'], ['castle', 'industrial'], ['viaduct', 'pecato']])('one can drive from %s to %s', (a, b) => {
    const p = near(a), q = near(b), r = router.route(p.x, p.z, q.x, q.z, 'drive');
    expect(r).toBeTruthy();
    const L = routeLength(r!), air = Math.hypot(p.x - q.x, p.z - q.z);
    expect(L).toBeGreaterThan(air * 0.8);
    expect(L).toBeLessThan(air * 3 + 1500);
  });
  it.each([['foter', 'nyakasko'], ['viaduct', 'kaptarkovek'], ['castle', 'biaito'], ['station', 'katalin']])('one can walk from %s to %s', (a, b) => {
    const p = near(a), q = near(b);
    expect(router.route(p.x, p.z, q.x, q.z, 'walk')).toBeTruthy();
  });
  it('every landmark can be reached on foot from Fő tér and from the platforms', () => {
    const none = LANDMARKS.filter((l) => !router.route(0, 5, l.x, l.z, 'walk') || !router.route(lm('station').x, lm('station').z, l.x, l.z, 'walk')).map((l) => l.id);
    expect(none).toEqual([]);
  });
  it('buildings do not stand on main roads', () => {
    let bad = 0, n = 0;
    for (const e of map.edges) { if (e.cls < 2 || e.cls > 8 || e.deck) continue; for (let i = 0; i < e.pts.length; i += 2) { n++; if (idx.buildingGap(e.pts[i], e.pts[i + 1], 1) <= 0) bad++; } }
    expect(bad / n).toBeLessThan(0.01);
  });
});
