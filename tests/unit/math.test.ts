import { describe, expect, it } from 'vitest';
import { clamp, damp, hash2, pointInPoly, polyArea, polyCenter, rng, segDist2, smooth, wrapAngle } from '../../src/core/math';
import { ITEMS } from '../../src/game/items';
import { RACES } from '../../src/game/races';
import { SPECS } from '../../src/entities/vehicle-models';

describe('math helpers', () => {
  it('wraps angles into ±π', () => { for (const a of [-20, -3.2, 0, 3.2, 7, 100]) { const w = wrapAngle(a); expect(Math.abs(w)).toBeLessThanOrEqual(Math.PI + 1e-9); expect(Math.sin(w)).toBeCloseTo(Math.sin(a), 6); } });
  it('damps independently of the frame rate', () => { let a = 0, b = 0; for (let i = 0; i < 60; i++) a = damp(a, 10, 4, 1 / 60); for (let i = 0; i < 20; i++) b = damp(b, 10, 4, 1 / 20); expect(a).toBeCloseTo(b, 6); });
  it('knows polygons', () => { const p = [0, 0, 10, 0, 10, 4, 0, 4]; expect(Math.abs(polyArea(p))).toBeCloseTo(40); expect(polyCenter(p)).toEqual([5, 2]); expect(pointInPoly(5, 2, p)).toBe(true); expect(pointInPoly(11, 2, p)).toBe(false); });
  it('measures distance to a segment', () => { expect(segDist2(5, 3, 0, 0, 10, 0)[0]).toBeCloseTo(9); expect(segDist2(-3, 4, 0, 0, 10, 0)[0]).toBeCloseTo(25); });
  it('is repeatable', () => { const a = rng(7), b = rng(7); for (let i = 0; i < 5; i++) expect(a()).toBe(b()); expect(hash2(3, 4)).toBe(hash2(3, 4)); expect(clamp(5, 0, 1)).toBe(1); expect(smooth(0, 1, 0.5)).toBeCloseTo(0.5); });
});

describe('game data makes sense', () => {
  it('items have prices and icons', () => { for (const [k, d] of Object.entries(ITEMS)) { expect(d.name, k).toBeTruthy(); expect(d.icon, k).toBeTruthy(); expect(d.price, k).toBeGreaterThanOrEqual(0); } });
  it('faster and bigger vehicles cost more', () => { expect(SPECS.sports.price).toBeGreaterThan(SPECS.sedan.price); expect(SPECS.sedan.price).toBeGreaterThan(SPECS.hatch.price); expect(SPECS.hatch.price).toBeGreaterThan(SPECS.scooter.price); expect(SPECS.scooter.price).toBeGreaterThan(SPECS.bicycle.price); });
  it('races have opening hours, prizes and rivals', () => { for (const r of RACES) { expect(r.via.length, r.id).toBeGreaterThan(1); expect(r.prize).toBeGreaterThan(0); expect(r.rivals.length).toBeGreaterThan(0); if (r.hours) expect(r.hours[1]).toBeGreaterThan(r.hours[0]); } });
});
