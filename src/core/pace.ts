/**
 * Keeps the frame rate up on slower computers by drawing at a lower resolution.
 * Fed with real frame times; answers with a new resolution factor when it should change.
 */
export class Pace {
  scale = 1;
  private sum = 0;
  private n = 0;
  private good = 0;
  /** a step up that turned out too slow is not tried again for a while */
  private wait = 6;
  private climbed = false;
  constructor(readonly min = 0.55) {}
  reset() { this.scale = 1; this.sum = this.n = this.good = 0; this.wait = 6; this.climbed = false; }
  feed(s: number): number | null {
    if (s > 0.25) return null; // a hitch or a hidden tab says nothing about the picture
    this.sum += s;
    this.n++;
    if (this.sum < 1.5) return null;
    const fps = this.n / this.sum, old = this.scale;
    this.sum = this.n = 0;
    if (fps < 42) {
      if (this.climbed) this.wait = Math.min(120, this.wait * 3);
      this.good = 0;
      this.scale = Math.max(this.min, this.scale * (fps < 26 ? 0.75 : 0.87));
    } else if (fps > 55 && this.scale < 1) {
      this.good += 1.5;
      if (this.good >= this.wait) { this.good = 0; this.scale = Math.min(1, this.scale * 1.12); this.climbed = true; return this.scale; }
    } else this.good = 0;
    this.climbed = false;
    return this.scale === old ? null : this.scale;
  }
}
