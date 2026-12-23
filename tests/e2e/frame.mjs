// The finished build inside a sandboxed frame that refuses pointer lock and runs under a strict
// content policy, as on hosting pages that embed games. Real clicks, keys and mouse drags.
import { start } from './lib.mjs';

const e = await start({ dist: true }), p = await e.browser.newPage({ viewport: { width: 1000, height: 620 } }), errs = [];
p.on('pageerror', (x) => errs.push(x.message));
p.on('console', (m) => { if (m.type() === 'error' && !/pointer ?lock/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
await p.route('**/index.html*', async (r) => { const q = await r.fetch(); await r.fulfill({ response: q, headers: { ...q.headers(), 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'" } }); });
await p.route('**/host.html', (r) => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><iframe src="/index.html" sandbox="allow-scripts allow-same-origin" style="border:0;width:1000px;height:620px"></iframe>' }));
await p.goto(e.url + 'host.html');
const f = await (await p.waitForSelector('iframe')).contentFrame();
await f.waitForFunction(() => window.__ready, null, { timeout: 180000 });
const rows = [], T = (w, ok, info = '') => rows.push([w, ok, info]), G = (fn) => f.evaluate(fn);
await f.click('.main nav button:has-text("New life")');
await f.click('.sheet button:has-text("Start living")');
await f.waitForFunction(() => window.__game.playing && !window.__game.player.frozen, null, { timeout: 60000 });
await p.waitForTimeout(3000);
T('the game starts from the menu', await G(() => !window.__game.inMenu));
const at = () => G(() => { const g = window.__game; return [g.player.pos.x, g.player.pos.z, g.rig.yaw]; });
let a = await at();
await p.mouse.move(600, 300); await p.mouse.down(); await p.mouse.move(700, 300, { steps: 6 }); await p.mouse.move(760, 300, { steps: 6 }); await p.mouse.up();
await p.waitForTimeout(800);
let b = await at();
T('dragging the mouse looks around without pointer lock', Math.abs(b[2] - a[2]) > 0.1 && (await G(() => !document.pointerLockElement)), (b[2] - a[2]).toFixed(2));
await p.keyboard.down('KeyW'); await p.waitForTimeout(6000); await p.keyboard.up('KeyW');
a = await at();
T('W walks', Math.hypot(a[0] - b[0], a[1] - b[1]) > 1, Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(1) + ' m');
await p.keyboard.press('Escape'); await p.waitForTimeout(1500);
T('Esc pauses', await G(() => window.__game.paused));
T('no errors', !errs.length, errs.slice(0, 4).join(' | '));
await e.stop();
for (const [w, ok, info] of rows) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${w}   ${info}`);
process.exit(rows.every((r) => r[1]) ? 0 : 1);
