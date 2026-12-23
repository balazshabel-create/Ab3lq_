// Dev helper: node tests/e2e/shot.mjs out.png '<js run with g = game>' [w h]
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return require(process.env.NODE_PATH ? process.env.NODE_PATH + '/playwright' : '/opt/node22/lib/node_modules/playwright'); } })();
const [, , out, js = '', w = 1280, h = 720] = process.argv;
const jobs = js.split('@@'); // several shots in one page: js@@js@@js -> out_0.png ...
const srv = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await srv.listen();
const url = `http://127.0.0.1:${srv.httpServer.address().port}/`;
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, reducedMotion: 'reduce' });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|GL Driver/i.test(m.text())) console.log('[' + m.type() + ']', m.text().slice(0, 1200)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 900)));
const t0 = Date.now();
await p.goto(url + (process.env.MENU ? '' : '?play'));
await p.waitForFunction('window.__ready', null, { timeout: 120000 });
console.log('boot', Date.now() - t0, 'ms');
await p.evaluate(() => { window.__game.manual = true; });
for (let i = 0; i < jobs.length; i++) {
  const r = await p.evaluate(async (js) => {
    const g = window.__game; const S = (n = 20, dt = 0.033) => { for (let i = 0; i < n; i++) g.step(dt, i === n - 1); };
    // C(x,z,h, tx,tz,th): look from a spot (heights above ground) with the player parked nearby
    const C = (x, z, h, tx, tz, th = 1.5, n = 6) => { g.player.teleport(tx, tz); g.debugCam = null; S(1); g.terrain.warm(x, z); g.debugCam = [x, g.map.height(x, z) + h, z, tx, g.map.height(tx, tz) + th, tz]; S(n); };
    const f = new Function('g', 'S', 'C', 'return (async()=>{' + js + '})()');
    const r = await f(g, S, C); g.step(0.016); const ri = g.renderer.info.render;
    return JSON.stringify({ r, calls: ri.calls, tris: ri.triangles });
  }, jobs[i]);
  console.log(i, r);
  await p.screenshot({ timeout: 120000, path: jobs.length > 1 ? out.replace('.png', `_${i}.png`) : out });
}
await b.close();
await srv.close();
process.exit(0);
