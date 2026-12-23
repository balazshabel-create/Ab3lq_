type Kid = Node | string | number | null | undefined | false;
type Props = { [k: string]: any };
/** Tiny element builder: h('div.card', { onclick }, ...children) */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}`, props?: Props | null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const [t, ...cls] = (tag as string).split('.'), e = document.createElement(t) as HTMLElementTagNameMap[K];
  if (cls.length) e.className = cls.join(' ');
  for (const k in props ?? {}) {
    const v = props![k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) (e as any)[k.toLowerCase()] = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k in e && k !== 'list' && typeof v !== 'string') (e as any)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  add(e, kids);
  return e;
}
function add(e: HTMLElement, kids: (Kid | Kid[])[]) {
  for (const c of kids) {
    if (Array.isArray(c)) add(e, c);
    else if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c));
  }
}
export const clear = (e: Element) => { while (e.firstChild) e.firstChild.remove(); };
const nf = new Intl.NumberFormat('hu-HU', { useGrouping: 'always' as any });
export const huf = (v: number) => `${nf.format(Math.round(v)).replace(/\s/g, ' ')} Ft`;
export const clock = (hour: number) => { const m = Math.floor(hour * 60 + 1e-6); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const metres = (d: number) => (d < 950 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);
/** Hungarian hiking-trail mark, used as the bullet and marker motif of the interface. */
export const trail = (c: 'k' | 'p' | 'z' | 's' = 'k') => h('i.trail', { 'data-c': c, 'aria-hidden': 'true' });
