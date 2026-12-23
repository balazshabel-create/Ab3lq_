import { beforeEach, describe, expect, it } from 'vitest';
import { deleteSlot, newSave, readSettings, readSlot, writeSettings, writeSlot, defaultSettings } from '../../src/game/state';

/** a storage with a limited size, like the browser's */
class Store {
  m = new Map<string, string>();
  constructor(public limit = 5e6) {}
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { if (v.length > this.limit) throw new Error('QuotaExceededError'); this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('saved games', () => {
  let s: Store;
  beforeEach(() => { s = new Store(); (globalThis as any).localStorage = s; for (const k of ['auto', '1', '2', '3']) deleteSlot(k); });
  it('survives a round trip', () => {
    const d = { ...newSave(), name: 'Dóri', money: 123456, day: 9, inv: { alma: 3 }, homes: { home1: { how: 'own', paidTo: 9 } } } as any;
    expect(writeSlot('1', d)).toBe(true);
    const r = readSlot('1')!;
    expect(r.name).toBe('Dóri');
    expect(r.money).toBe(123456);
    expect(r.inv).toEqual({ alma: 3 });
    expect(r.homes).toEqual(d.homes);
  });
  it('fills fields that an older save does not know', () => {
    s.setItem('biatorbagy-life:2', JSON.stringify({ v: 1, name: 'Régi', money: 5 }));
    const r = readSlot('2')!;
    expect(r.name).toBe('Régi');
    expect(r.photos).toEqual([]);
    expect(r.hour).toBe(newSave().hour);
  });
  it('ignores broken and foreign data', () => {
    s.setItem('biatorbagy-life:3', '{"v":1,');
    expect(readSlot('3')).toBeNull();
    s.setItem('biatorbagy-life:3', '{"v":99}');
    expect(readSlot('3')).toBeNull();
  });
  it('keeps the progress and drops the pictures when the storage is full', () => {
    s.limit = 4000;
    const d = { ...newSave(), money: 777, photos: [{ id: 'place:viaduct', score: 81, day: 1, img: 'x'.repeat(9000) }] } as any;
    expect(writeSlot('1', d)).toBe(true);
    const r = JSON.parse(s.getItem('biatorbagy-life:1')!);
    expect(r.money).toBe(777);
    expect(r.photos[0].score).toBe(81);
    expect(r.photos[0].img).toBeUndefined();
  });
  it('remembers settings', () => {
    writeSettings({ ...defaultSettings(), volume: 0.2, quality: 'low' });
    expect(readSettings().volume).toBe(0.2);
    expect(readSettings().quality).toBe('low');
  });
});
