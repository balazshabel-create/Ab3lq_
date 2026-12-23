// every course: start it, drive the player along the course line at a fair pace, check the finish
const out=[]; const SP={bike:6.4,car:15,foot:3.8};
for(const st of g.races.starts){ const d=st.def; g.S.hour=19; g.S.money=1e6;
  const need=d.kind==='foot'?null:d.kind==='bike'?'mtb':'sedan'; let v=null; g.player.teleport(st.x+3,st.z,undefined,0);
  if(need){ v=g.spawnVehicle(need,st.x,st.z,st.h,'player'); g.driving.seat(v);} 
  g.races.start(d.id); const R=g.races.on; if(!R){out.push(d.id+' did not start');continue}
  S(130,0.033); let s=0,t=0,maxd=0; const P=R.pts;
  while(g.races.on&&t<1500){ s=Math.min(R.len,s+SP[d.kind]*0.05); let i=P.findIndex(p=>p.s>=s); if(i<0)i=P.length-1; const p=P[i],q=P[Math.min(P.length-1,i+2)],h=Math.atan2(q.x-p.x,q.z-p.z);
    if(v){v.pos.set(p.x,g.surf.ground(p.x,p.z,v.pos.y+1,2),p.z);v.heading=h;v.vel.set(0,0,0);v.v=0;} else {g.player.pos.set(p.x,g.surf.ground(p.x,p.z,g.player.pos.y+1,2),p.z);}
    if(Math.round(t*20)%600===0) for(const r of R.rivals){const o=r.v?r.v.pos:r.ch.root.position; if(!isFinite(o.x+o.y+o.z)) out.push('NaN rival'); const gy=g.map.height(o.x,o.z); maxd=Math.max(maxd,Math.abs(o.y-gy));}
    g.step(0.05,false); t+=0.05; if(t>3&&!g.races.on)break; }
  out.push([d.id,Math.round(R.len)+'m','t='+t.toFixed(0),'gates '+R.gates.length,'place '+(1+R.rivals.filter(r=>r.done).length),'rivals '+R.rivals.map(r=>Math.round(r.s)).join('/'),'dy '+maxd.toFixed(1),g.S.best['race:'+d.id]].join(' '));
  if(g.races.on)g.races.stop(); if(v){g.driving.drop();g.vehicles.remove(v);} g.traffic.closed=false; }
return out.map(l=>[l.split(' ')[0]+' race',/place \d/.test(l)&&!/NaN|undefined/.test(l),l]).concat([['streets reopen afterwards',!g.traffic.closed&&!g.player.frozen,'']]);
