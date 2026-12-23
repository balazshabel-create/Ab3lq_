/** Uniform spatial hash over item ids; ids are de-duplicated per query. */
export class GridIndex {
  private cells = new Map<number, number[]>();
  private stamp = new Uint32Array(1024);
  private tick = 0;
  private out: number[] = [];
  constructor(readonly size: number) {}
  private key(i: number, j: number) {
    return (i + 4096) * 8192 + (j + 4096);
  }
  insert(id: number, x0: number, z0: number, x1: number, z1: number) {
    const s = this.size;
    if (id >= this.stamp.length) {
      const n = new Uint32Array(Math.max(id + 1, this.stamp.length * 2));
      n.set(this.stamp);
      this.stamp = n;
    }
    for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++)
      for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) {
        const k = this.key(i, j), c = this.cells.get(k);
        if (c) c.push(id);
        else this.cells.set(k, [id]);
      }
  }
  /** Returned array is reused by the next query on this index. */
  query(x0: number, z0: number, x1: number, z1: number): number[] {
    const s = this.size, out = this.out, t = ++this.tick;
    out.length = 0;
    for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++)
      for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) {
        const c = this.cells.get(this.key(i, j));
        if (c) for (const id of c) if (this.stamp[id] !== t) (this.stamp[id] = t), out.push(id);
      }
    return out;
  }
  near(x: number, z: number, r: number) {
    return this.query(x - r, z - r, x + r, z + r);
  }
  clear() {
    this.cells.clear();
  }
}
