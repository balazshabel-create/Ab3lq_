// the places everyone in town knows are there, reachable and drawn
const R = [];
for (const [x, z, name, min, max] of [[690, 276, 'viaduct', 200, 1400], [0, 5, 'Fő tér', 150, 1400], [-1250, 968, 'castle', 150, 1400], [822, -655, 'station', 150, 1400], [522, 2531, 'Madárszirt', 100, 1400], [2235, 1616, 'Kaptárkövek', 100, 1400]]) {
  g.teleport(x + 25, z + 25, 0); S(10);
  const i = g.renderer.info.render;
  R.push([name + ' is drawn within budget', i.calls > 40 && i.calls < 900 && i.triangles < 2.6e6, `${i.calls} calls, ${(i.triangles / 1e6).toFixed(2)} M triangles`]);
}
g.teleport(-1190, 1330, 0);
const inside = []; g.S.hour = 11;
for (const c of ['grocery', 'bakery', 'cafe', 'pub', 'clothes', 'bank', 'post', 'townhall', 'culture', 'gym', 'garage', 'church', 'hotel', 'library']) {
  const p = g.places.nearest(0, 0, (q) => q.cat === c); if (!p) { inside.push(c + ' missing'); continue; }
  g.indoor.enterPlace(p); S(16, 0.06); if (!g.indoor.inside) inside.push(c + ' closed'); else { g.indoor.leave(); S(16, 0.06); if (g.indoor.inside) { inside.push(c + ' has no way out'); g.indoor.abort(); } }
}
R.push(['fourteen kinds of public buildings can be entered', !inside.length, inside.join(', ')]);
// all seasons and all weather without a script error
for (const s of ['spring', 'summer', 'autumn', 'winter']) for (const w of ['sunny', 'rain', 'storm', 'fog', 'snow']) { g.settings.season = s; g.weather.force = w; g.weather.snap(); S(1); }
R.push(['every season and weather draws', true, '']);
return R;
