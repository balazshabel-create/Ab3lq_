import { createRequire } from 'node:module';
import { createServer, preview } from 'vite';

const require = createRequire(import.meta.url);
export const pw = (() => { try { return require('playwright'); } catch { return require(process.env.NODE_PATH ? process.env.NODE_PATH + '/playwright' : '/opt/node22/lib/node_modules/playwright'); } })();

/** Serves the sources (or the finished build with { dist: true }) and opens a browser. */
export async function start({ dist = false } = {}) {
  const srv = dist ? await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' }) : await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  if (!dist) await srv.listen();
  const url = `http://127.0.0.1:${srv.httpServer.address().port}/`;
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  /** a page with a booted game whose time only moves when a check says so */
  const open = async ({ menu = false, device = null, w = 1280, h = 720, log = () => {} } = {}) => {
    const ctx = await browser.newContext({ ...(device ? pw.devices[device] : { viewport: { width: +w, height: +h } }), reducedMotion: 'reduce' }), p = await ctx.newPage();
    p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|GL Driver|outside nominal|AudioContext/i.test(m.text())) log(`[${m.type()}] ${m.text().slice(0, 1200)}`); });
    p.on('pageerror', (e) => log('[pageerror] ' + e.stack?.slice(0, 900)));
    await p.goto(url + (menu ? '' : '?play'));
    await p.waitForFunction('window.__ready', null, { timeout: 180000 });
    await p.evaluate(() => { window.__game.manual = true; });
    if (device) {
      const cdp = await ctx.newCDPSession(p);
      await p.exposeFunction('__touch', (t, x, y) => cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[t], touchPoints: t === 'up' ? [] : [{ x, y }] }));
    }
    return p;
  };
  return { url, browser, open, stop: async () => { await browser.close(); await (dist ? new Promise((r) => srv.httpServer.close(r)) : srv.close()); } };
}

/** Runs the body of a check inside the page: g = game, S(n, dt) = n steps, C(...) = look from a spot. */
export const run = (p, js) => p.evaluate(async (js) => {
  const g = window.__game;
  const S = (n = 20, dt = 0.033) => { for (let i = 0; i < n; i++) g.step(dt, i === n - 1); };
  const C = (x, z, h, tx, tz, th = 1.5, n = 6) => { g.player.teleport(tx, tz); g.debugCam = null; S(1); g.terrain.warm(x, z); g.debugCam = [x, g.map.height(x, z) + h, z, tx, g.map.height(tx, tz) + th, tz]; S(n); };
  return await new Function('g', 'S', 'C', 'return (async()=>{' + js + '\n})()')(g, S, C);
}, js);
