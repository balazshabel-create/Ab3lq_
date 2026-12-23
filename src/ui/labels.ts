import * as THREE from 'three';
import { h } from './dom';

/** Speech bubbles and name tags that follow people on screen. */
export class Labels {
  root = h('div.labels');
  private items: { e: HTMLElement; at: () => THREE.Vector3 | null; t: number; key: object }[] = [];
  private tag = h('div.tag');
  private tagAt: THREE.Vector3 | null = null;
  constructor(parent: HTMLElement) { parent.append(this.root); this.root.append(this.tag); this.tag.style.display = 'none'; }
  say(key: object, text: string, at: () => THREE.Vector3 | null, secs = 2.8) {
    this.drop(key);
    if (this.items.length > 6) this.items.shift()!.e.remove();
    const e = h('div.bubble', null, text);
    this.root.append(e);
    this.items.push({ e, at, t: secs, key });
  }
  drop(key: object) { this.items = this.items.filter((i) => (i.key === key ? (i.e.remove(), false) : true)); }
  setTag(text: string | null, sub = '', at?: THREE.Vector3) {
    this.tagAt = text && at ? at : null;
    if (text) { const k = `${text}|${sub}`; if (this.tag.dataset.k !== k) { this.tag.dataset.k = k; this.tag.replaceChildren(h('b', null, text), sub ? h('span', null, sub) : ''); } }
  }
  update(cam: THREE.Camera, dt: number, w: number, hh: number) {
    const v = new THREE.Vector3(), place = (e: HTMLElement, p: THREE.Vector3 | null) => {
      if (!p) { e.style.display = 'none'; return; }
      v.copy(p).project(cam);
      const on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.2;
      e.style.display = on ? '' : 'none';
      if (on) e.style.transform = `translate(-50%,-100%) translate(${((v.x + 1) / 2) * w}px,${((1 - v.y) / 2) * hh}px)`;
    };
    this.items = this.items.filter((i) => { i.t -= dt; if (i.t <= 0) { i.e.remove(); return false; } place(i.e, i.at()); return true; });
    place(this.tag, this.tagAt);
  }
}
