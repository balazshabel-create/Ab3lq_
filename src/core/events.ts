type Fn = (p: any) => void;
/** Tiny pub/sub used to let independent systems (missions, jobs, UI, audio ...) react to each other. */
class Bus {
  private map = new Map<string, Set<Fn>>();
  on(type: string, fn: Fn) {
    let s = this.map.get(type);
    if (!s) this.map.set(type, (s = new Set()));
    s.add(fn);
    return () => s!.delete(fn);
  }
  emit(type: string, payload?: unknown) {
    const s = this.map.get(type);
    if (s) for (const f of [...s]) f(payload);
  }
}
export const bus = new Bus();
