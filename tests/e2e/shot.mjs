// Dev helper: node tests/e2e/shot.mjs out.png '<js run with g = game>' [w h]
import { run, start } from './lib.mjs';
const [, , out, js = '', w = 1280, h = 720] = process.argv;
const jobs = js.split('@@'); // several shots in one page: js@@js@@js -> out_0.png ...
const e = await start({ dist: !!process.env.DIST }), t0 = Date.now(), p = await e.open({ menu: !!process.env.MENU, device: process.env.DEVICE, w, h, log: console.log });
console.log('boot', Date.now() - t0, 'ms');
for (let i = 0; i < jobs.length; i++) {
  const r = await run(p, jobs[i]);
  console.log(i, await p.evaluate((r) => { const g = window.__game; g.step(0.016); const q = g.renderer.info.render; return JSON.stringify({ r, calls: q.calls, tris: q.triangles }); }, r));
  await p.screenshot({ timeout: 120000, path: jobs.length > 1 ? out.replace('.png', `_${i}.png`) : out });
}
// sounds rendered offline by a job (window.__wav: name -> base64 PCM16 mono at 22 050 Hz)
if (process.env.WAV) {
  const { writeFileSync } = await import('node:fs');
  for (const [k, v] of Object.entries(await p.evaluate(() => window.__wav ?? {}))) {
    const d = Buffer.from(v, 'base64'), hd = Buffer.alloc(44);
    hd.write('RIFF', 0); hd.writeUInt32LE(36 + d.length, 4); hd.write('WAVEfmt ', 8); hd.writeUInt32LE(16, 16); hd.writeUInt16LE(1, 20); hd.writeUInt16LE(1, 22); hd.writeUInt32LE(22050, 24); hd.writeUInt32LE(44100, 28); hd.writeUInt16LE(2, 32); hd.writeUInt16LE(16, 34); hd.write('data', 36); hd.writeUInt32LE(d.length, 40);
    writeFileSync(`${process.env.WAV}/${k}.wav`, Buffer.concat([hd, d]));
  }
}
await e.stop();
process.exit(0);
