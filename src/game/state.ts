import type { Look } from '../entities/character';
import { defaultLook } from '../entities/character';
import type { VKind } from '../entities/vehicle-models';

export interface OwnedVehicle { key: string; kind: VKind; paint: number; fuel: number; cond: number; dirt: number; engine: number; tyres: number; x: number; z: number; h: number; out: boolean }
export interface Tenure { how: 'own' | 'rent' | 'let'; paidTo: number }
export interface Rel { v: number; met: number; last: number; gift: number; coffee?: boolean }
export interface MissionState { stage: number; n?: number; t?: number; data?: any }

/** Everything that is written to a save slot. */
export interface SaveData {
  v: 1; name: string; look: Look; x: number; z: number; h: number; day: number; hour: number; doy: number;
  money: number; bank: number; hunger: number; energy: number; comfort: number;
  inv: Record<string, number>; vehicles: OwnedVehicle[]; homes: Record<string, Tenure>; rel: Record<string, Rel>;
  active: Record<string, MissionState>; done: string[]; tracked: string; found: string[]; coll: string[]; photos: { id: string; day: number; score: number; img?: string }[];
  clothes: string[]; best: Record<string, number>; stats: Record<string, number>; jobs: Record<string, number>; weather: string; seedDay: number; inVehicle?: string; saved?: number; played: number;
}
export const START_MONEY = 25000;
export const newSave = (): SaveData => ({
  v: 1, name: 'Bence', look: defaultLook(), x: -6, z: 22, h: 2.4, day: 1, hour: 8.5, doy: 128, money: START_MONEY, bank: 0, hunger: 0.8, energy: 0.95, comfort: 0.7,
  inv: { alma: 2, viz: 1 }, vehicles: [], homes: {}, rel: {}, active: {}, done: [], tracked: '', found: [], coll: [], photos: [], clothes: [], best: {}, stats: {}, jobs: {}, weather: 'fair', seedDay: 0, played: 0,
});

export interface Settings { quality: 'low' | 'medium' | 'high' | 'ultra'; volume: number; music: number; sens: number; invertY: boolean; fov: number; /** lower the resolution when the frame rate drops */ adapt: boolean; dayMinutes: number; needs: boolean; traffic: number; people: number; labels: boolean; season: 'auto' | 'spring' | 'summer' | 'autumn' | 'winter' }
export const defaultSettings = (): Settings => ({ quality: 'high', volume: 0.7, music: 0.35, sens: 1, invertY: false, fov: 62, adapt: true, dayMinutes: 36, needs: true, traffic: 1, people: 1, labels: true, season: 'auto' });

const KEY = 'biatorbagy-life';
const mem = new Map<string, string>(); // used when the browser refuses storage
const store = {
  get(k: string) { try { return localStorage.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } },
  set(k: string, v: string) { mem.set(k, v); try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k: string) { mem.delete(k); try { localStorage.removeItem(k); } catch { /* storage blocked */ } },
};
export const SLOTS = ['auto', '1', '2', '3'] as const;
export function readSlot(slot: string): SaveData | null {
  const s = store.get(`${KEY}:${slot}`);
  if (!s) return null;
  try {
    const d = JSON.parse(s);
    return d && d.v === 1 ? { ...newSave(), ...d } : null;
  } catch { return null; }
}
export function writeSlot(slot: string, d: SaveData): boolean {
  const o = { ...d, saved: Date.now() }, k = `${KEY}:${slot}`;
  // photos are the only large part: when the storage is full the progress matters more than the pictures
  return store.set(k, JSON.stringify(o)) || store.set(k, JSON.stringify({ ...o, photos: o.photos.map(({ img: _, ...p }) => p) }));
}
export const deleteSlot = (slot: string) => store.del(`${KEY}:${slot}`);
export function readSettings(): Settings {
  try { return { ...defaultSettings(), ...JSON.parse(store.get(`${KEY}:settings`) ?? '{}') }; } catch { return defaultSettings(); }
}
export const writeSettings = (s: Settings) => store.set(`${KEY}:settings`, JSON.stringify(s));
