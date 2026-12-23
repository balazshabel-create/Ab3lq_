// plays every mission from the offer to the reward by doing what each stage asks for
const log=[]; const M=g.missions; g.S.money=5e6; g.settings.needs=false;
const run=(sec,dt=0.05)=>{for(let i=0;i<sec/dt;i++)g.step(dt,false)};
const pickOpt=(n,re)=>n.options.find(o=>re.test(o.label));
const menu=(t)=>({text:t,options:[]});
const order=['start','main','dog','basket','photos','carp','retro','rider','moving','birds','match','clean','hike','bus'];
for(const id of order){ const d=M.def(id), before=g.S.money; let ok=true, steps=[];
  if(id==='start') M.accept(d); else { const w=d.giver(); if(!w){log.push(id+' NO GIVER');continue}
    const n=g.conversation(w); const o=n.options.find(o=>o.label===d.ask); if(!o){log.push(id+' giver '+w.name+' has no option; got '+n.options.map(o=>o.label).join('|'));continue}
    o.run().options[0].run(); }
  let guard=0;
  while(g.S.active[id]&&guard++<40){ const m=g.S.active[id], s=d.stages[m.stage], st=m.stage; const t=M.target(d,m); steps.push(s.type[0]+(t?`@${Math.round(t.x)},${Math.round(t.z)}`:''));
    for(const [i,n] of Object.entries(s.needs??{})) if(g.life.count(i)<n) g.life.give(i,n,true);
    if(s.type==='talk'){ const w=s.who(m); if(!w){log.push(id+' stage '+st+' nobody');ok=false;break} const o=M.options(w,menu).find(o=>o.label===s.say); if(!o){ok=false;log.push(id+' stage '+st+' talk option missing');break} o.run(); }
    else if(s.type==='act'){ if(id==='moving'){ const v=g.spawnVehicle('van',t.x+3,t.z+3,0,'share'); } g.player.teleport(t.x,t.z); run(0.3); const a=[]; for(const f of g.act.extra) f(g.player.pos.x,g.player.pos.z,g.player.pos.y,(q)=>a.push(q)); const q=a.find(q=>q.label===s.say); if(!q){ok=false;log.push(id+' stage '+st+' no act; offered '+a.map(q=>q.label).join('|')+' at dist '+Math.hypot(t.x-g.player.pos.x,t.z-g.player.pos.z).toFixed(1));break} q.run(); run(4); }
    else if(s.type==='go'){ g.player.teleport(t.x+2,t.z+2); run(0.5); }
    else { const n=s.count??1; for(let k=0;k<n;k++){ const E={photo:id==='birds'?{id:['animal:deer','animal:swan'][k],score:70}:{id:'place:p'+k,score:80},fish:{kind:'ponty',w:5},race:{id:'viaduct',place:1},penalties:5,'job:done':{id:'park',pay:1},enter:{cat:'culture'}}; if(s.ev==='enter')g.S.hour=18; g.events.emit(s.ev,E[s.ev]??null); } run(0.3); }
    if(g.S.active[id]&&g.S.active[id].stage===st&&s.type!=='event'){log.push(id+' stage '+st+' did not advance');ok=false;break}
    if(g.S.active[id]&&g.S.active[id].stage===st){log.push(id+' event stage stuck '+st+' '+s.ev);ok=false;break}
  }
  log.push(`${id}: ${ok&&g.S.done.includes(id)?'done':'FAILED'} +${g.S.money-before} ${steps.join(' ')}`); g.play.quit(); g.player.frozen=false; }
const R=log.map(l=>[l.split(':')[0]+' mission',/: done/.test(l),l]);R.push(['no mission left open',!Object.keys(g.S.active).length,'']);
return R;
void {log,left:Object.keys(g.S.active),veh:g.S.vehicles.map(v=>v.kind)}
