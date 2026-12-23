import { h } from './dom';

export interface Option { label: string; sub?: string; run: () => Node_ | null | void; off?: boolean }
export interface Node_ { text: string; options: Option[] }
export interface Speaker { name: string; sub: string; mood?: string }

/** The conversation window: one line of speech and numbered answers. */
export class Dialog {
  open = false;
  private box: HTMLElement | null = null;
  private ops: Option[] = [];
  private who: Speaker | null = null;
  onClose: (() => void) | null = null;
  onSpeak: ((text: string) => void) | null = null;
  constructor(private parent: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.open) return;
      const n = e.code.startsWith('Digit') ? +e.code.slice(5) : e.code.startsWith('Numpad') ? +e.code.slice(6) : 0;
      if (n >= 1 && n <= this.ops.length) (e.preventDefault(), e.stopImmediatePropagation(), this.choose(n - 1));
      else if (e.code === 'Escape') (e.preventDefault(), e.stopImmediatePropagation(), this.close());
    }, true);
  }
  start(who: Speaker, node: Node_, onClose?: () => void) {
    this.who = who;
    this.open = true;
    this.onClose = onClose ?? null;
    this.show(node);
  }
  setMood(m: string) { if (this.who) this.who.mood = m; }
  show(node: Node_) {
    this.box?.remove();
    const w = this.who!;
    const all = node.options.filter((o) => !o.off);
    this.ops = all.length > 9 ? [...all.slice(0, 8), all[all.length - 1]] : all; // the way out always stays reachable
    const ops = h('div.ops', null, this.ops.map((o, i) => h('button', { onclick: () => this.choose(i) }, h('kbd', null, String(i + 1)), h('span', null, o.label, o.sub ? h('small', null, `  ${o.sub}`) : null))));
    this.box = h('div.dlg', { role: 'dialog', 'aria-label': `Conversation with ${w.name}` }, h('div.who', null, h('b', null, w.name), h('span', null, w.sub), w.mood ? h('em', null, w.mood) : null), h('div.say', { 'aria-live': 'polite' }, node.text), ops);
    this.parent.append(this.box);
    this.onSpeak?.(node.text);
    (ops.firstChild as HTMLElement | null)?.focus({ preventScroll: true });
  }
  private choose(i: number) {
    const o = this.ops[i], box = this.box;
    if (!o) return;
    const n = o.run();
    if (n) this.show(n);
    else if (this.box === box && this.open) this.close();
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.box?.remove();
    this.box = null;
    const f = this.onClose;
    this.onClose = null;
    f?.();
  }
}
