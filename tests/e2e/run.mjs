// Browser checks: npm run e2e [-- name …] [--dist]
// Every file in checks/ runs in its own page and returns rows of [what, ok, details].
import { readdirSync, readFileSync } from 'node:fs';
import { run, start } from './lib.mjs';

const args = process.argv.slice(2), dist = args.includes('--dist'), only = args.filter((a) => !a.startsWith('--'));
const dir = new URL('./checks/', import.meta.url), all = readdirSync(dir).map((f) => f.replace('.js', '')).filter((n) => !only.length || only.includes(n));
const OPT = { save: { menu: true }, touch: { device: 'Pixel 7 landscape' } };
const e = await start({ dist });
let bad = 0, good = 0;
const work = async () => {
  for (let n = all.shift(); n; n = all.shift()) {
    const t = Date.now(), errs = [], rows = [];
    try {
      const p = await e.open({ ...OPT[n], w: 960, h: 540, log: (s) => errs.push(s) });
      rows.push(...(await run(p, readFileSync(new URL(n + '.js', dir), 'utf8'))));
      await p.context().close();
    } catch (x) { rows.push(['finishes without a crash', false, String(x.message ?? x).slice(0, 600)]); }
    rows.push(['no errors in the console', !errs.length, errs.slice(0, 3).join('\n')]);
    console.log(`\n${n} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
    for (const [what, ok, info] of rows) { ok ? good++ : bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${info ? `   ${info}` : ''}`); }
  }
};
await Promise.all([work(), work(), work()]);
await e.stop();
console.log(`\n${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
