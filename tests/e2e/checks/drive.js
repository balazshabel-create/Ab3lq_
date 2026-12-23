// physics, streaming and long unattended simulation
const R = [], keys = (...k) => { g.input.down.clear(); for (const q of k) g.input.down.add(q); };
let best = null, bs = 0;
for (const e of g.map.edges) { if (e.cls < 4 || e.cls > 8 || e.len < 300) continue; const n = e.pts.length, d = Math.hypot(e.pts[n - 2] - e.pts[0], e.pts[n - 1] - e.pts[1]); if (d / e.len > 0.995 && d > bs) (bs = d), (best = e); }
const e = best, h = Math.atan2(e.pts[2] - e.pts[0], e.pts[3] - e.pts[1]);
g.traffic.target = 0; g.input.enabled = true; g.teleport(e.pts[0], e.pts[1], h);
const want = { hatch: [70, 170], sports: [100, 280], bus: [35, 105], moto: [90, 220], bicycle: [15, 36] };
for (const k in want) {
  const v = g.spawnVehicle(k, e.pts[0] + Math.sin(h) * 8, e.pts[1] + Math.cos(h) * 8, h, 'share');
  g.driving.seat(v); keys('KeyW');
  let top = 0;
  for (let i = 0; i < 60 * 12; i++) { g.step(1 / 60, false); top = Math.max(top, v.v * 3.6); if (Math.hypot(v.pos.x - e.pts[0], v.pos.z - e.pts[1]) > e.len - 60) break; }
  keys('KeyS'); let t = 0; while (v.v > 0.3 && t++ < 900) g.step(1 / 60, false);
  R.push([k + ' accelerates and stops', top > want[k][0] && top < want[k][1] && v.v <= 0.3, Math.round(top) + ' km/h, stops in ' + (t / 60).toFixed(1) + ' s']);
  if (k === 'hatch') { for (let i = 0; i < 120; i++) g.step(1 / 60, false); R.push(['reversing', v.v < -1, (v.v * 3.6).toFixed(1) + ' km/h']); keys('KeyW', 'KeyA'); const h0 = v.heading; for (let i = 0; i < 150; i++) g.step(1 / 60, false); R.push(['A steers to the left', v.heading - h0 > 0.2, '']); }
  keys(); g.driving.drop(); g.vehicles.remove(v);
}
// walk: the player is stopped by walls
const b = g.map.buildings.filter((q) => q.type === 'house' && Math.hypot(q.cx, q.cz) < 400)[3];
g.teleport(b.doorX + Math.sin(b.doorA) * 6, b.doorZ + Math.cos(b.doorA) * 6, b.doorA + Math.PI); g.rig.yaw = b.doorA + Math.PI; keys('KeyW', 'ShiftLeft');
for (let i = 0; i < 300; i++) g.step(1 / 60, false);
keys();
const p = g.player.pos; let c = false; for (let i = 0, q = b.poly, n = q.length / 2, j = n - 1; i < n; j = i++) if (q[i * 2 + 1] > p.z !== q[j * 2 + 1] > p.z && p.x < ((q[j * 2] - q[i * 2]) * (p.z - q[i * 2 + 1])) / (q[j * 2 + 1] - q[i * 2 + 1]) + q[i * 2]) c = !c;
R.push(['walls stop the player', !c, '']);
// three minutes of town life at the busiest crossing, then a trip across the map
g.traffic.target = 24; g.teleport(30, 30, 0);
let stuck = 0;
for (let i = 0; i < 3600; i++) g.step(0.05, false);
for (const a of g.traffic.agents) if (a.stuck > 60) stuck++;
R.push(['traffic keeps flowing', stuck <= 2 && g.traffic.agents.length > 10, stuck + ' of ' + g.traffic.agents.length + ' cars stuck']);
R.push(['residents are out and about', g.crowd.list.length > 8, g.crowd.list.length + ' people, ' + g.crowd.list.filter((a) => a.mode === 'walk').length + ' walking']);
// the same round trip again and again: after the caches are warm nothing may pile up any more
for (const [x, z] of [[-4400, -2400], [4900, 5200], [-4300, 5000], [4800, -2300]]) { g.teleport(x, z, 0); S(4); if (!isFinite(g.player.pos.y)) R.push(['position is a number', false, x + ',' + z]); }
const count = () => { const s = new Set(); g.scene.traverse((o) => o.geometry && s.add(o.geometry)); return s.size; }, scene = [], gpu = [];
for (let r = 0; r < 9; r++) { for (const [x, z] of [[-1190, 1300], [2235, 1616], [690, 276], [0, 0]]) { g.teleport(x, z, 0); S(10, 0.05); } scene.push(count()); gpu.push(g.renderer.info.memory.geometries); }
R.push(['the scene does not grow while travelling', scene[8] - scene[2] < 40, scene.join(' ')]);
R.push(['graphics memory settles', gpu[8] - gpu[5] < 25, gpu.join(' ')]);
return R;
