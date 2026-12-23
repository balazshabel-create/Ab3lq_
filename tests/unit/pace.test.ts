import { describe, expect, it } from 'vitest';
import { Pace } from '../../src/core/pace';

const run = (p: Pace, fps: (scale: number) => number, seconds: number) => { let changes = 0; for (let t = 0; t < seconds;) { const s = 1 / fps(p.scale); t += s; if (p.feed(s) !== null) changes++; } return changes; };

describe('adaptive resolution', () => {
  it('leaves a fast computer alone', () => { const p = new Pace(); expect(run(p, () => 60, 60)).toBe(0); expect(p.scale).toBe(1); });
  it('goes down on a slow one but never below the limit', () => { const p = new Pace(); run(p, () => 15, 60); expect(p.scale).toBeCloseTo(0.55); });
  it('ignores hitches', () => { const p = new Pace(); for (let i = 0; i < 100; i++) p.feed(0.6); expect(p.scale).toBe(1); });
  it('recovers when it gets faster', () => { const p = new Pace(); run(p, () => 20, 10); expect(p.scale).toBeLessThan(0.8); run(p, () => 60, 300); expect(p.scale).toBe(1); });
  it('does not swing back and forth at the edge', () => { const p = new Pace(), late = (() => { run(p, (k) => Math.min(60, 36 / k ** 1.6), 300); return run(p, (k) => Math.min(60, 36 / k ** 1.6), 300); })(); expect(late).toBeLessThan(8); });
});
