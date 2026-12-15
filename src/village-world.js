(function(root){
'use strict';
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
function graph(world){return world.roads.map(r=>({...r,length:distance(world.nodes[r.a],world.nodes[r.b])}));}
function route(world,from,to,closed=[]){
 if(!world.nodes[from]||!world.nodes[to])return null;if(from===to)return [];
 const roads=graph(world).filter(r=>!closed.includes(r.id)),cost=new Map([[from,0]]),previous=new Map(),pending=new Set(Object.keys(world.nodes));
 while(pending.size){let u=null;for(const id of pending)if(cost.has(id)&&(u===null||cost.get(id)<cost.get(u)))u=id;if(u===null)break;pending.delete(u);if(u===to)break;for(const r of roads){const v=r.a===u?r.b:r.b===u?r.a:null;if(!v||!pending.has(v))continue;const n=cost.get(u)+r.length/r.speed;if(!cost.has(v)||n<cost.get(v)){cost.set(v,n);previous.set(v,{from:u,road:r.id,forward:r.a===u});}}}
 if(!previous.has(to))return null;const result=[];for(let v=to;v!==from;){const p=previous.get(v);result.unshift({road:p.road,forward:p.forward});v=p.from;}return result;
}
function parkSummary(save){return {pitches:Array.isArray(save?.pitches)?save.pitches.length:0,occupied:Array.isArray(save?.guests)?save.guests.length:0,guests:(save?.guests||[]).reduce((n,g)=>n+(Number(g.party?.headcount)||1),0),cash:Number(save?.cash)||0};}
function createSimulation(world,summary={pitches:0,occupied:0}){
 const roads=graph(world),byId=new Map(roads.map(r=>[r.id,r]));
 return {world,roads,byId,summary,time:0,spawnClock:0,cars:[],sequence:0,completed:0,totalDelay:0,mode:'park',bypassWorks:false,paused:false};
}
function signal(sim,forward){const phase=sim.time%28;return forward?phase<8:phase>=14&&phase<22;}
function spawn(sim){
 const n=sim.sequence++,routes=[['north','south','Through'],['south','north','Through'],['south','beach','Village'],['beach','north','Village'],['north','parkGate','Guest'],['parkGate','south','Guest'],['west','beach','Service'],['south','parkGate','Guest']];
 const ambientRoutes=[['north','southVillage','Through','centre'],['southVillage','north','Through','centre'],
  ['north','shopsEast','Village','centre'],['shopsEast','north','Village','centre']];
 const available=sim.mode==='ambient'?ambientRoutes:routes;
 const choice=available[n%available.length];
 if(choice[2]==='Guest'&&sim.mode==='park'&&!sim.summary.pitches)return;
 const closed=sim.bypassWorks?['bypass']:[];
 const firstLeg=route(sim.world,choice[0],choice[3]||choice[1],closed);
 const lastLeg=choice[3]?route(sim.world,choice[3],choice[1],closed):[];
 const steps=firstLeg&&lastLeg&&firstLeg.concat(lastLeg);if(!steps?.length)return;
 const first=steps[0];if(sim.cars.some(c=>c.route[c.step].road===first.road&&c.route[c.step].forward===first.forward&&c.progress<c.length+12))return;
 const free=steps.reduce((t,p)=>{const r=sim.byId.get(p.road);return t+r.length/r.speed;},0);
 sim.cars.push({id:n,route:steps,step:0,progress:0,kind:choice[2],startedAt:sim.time,freeTime:free,wait:0,speed:0,length:choice[2]==='Guest'?21:choice[2]==='Service'?20:13});
}
function canEnter(sim,car,step){
 const r=sim.byId.get(step.road);
 if(r.singleLane&&(!signal(sim,step.forward)||sim.cars.some(c=>c!==car&&c.route[c.step].road===r.id&&c.route[c.step].forward!==step.forward)))return false;
 return !sim.cars.some(c=>c!==car&&c.route[c.step].road===r.id&&c.route[c.step].forward===step.forward&&c.progress<c.length+12);
}
function advance(sim,seconds){
 if(sim.paused||!Number.isFinite(seconds)||seconds<=0)return sim;
 // Small deterministic steps keep signals and following gaps stable after slow frames.
 for(let left=Math.min(seconds,60);left>1e-9;){const dt=Math.min(.1,left);left-=dt;sim.time+=dt;sim.spawnClock+=dt;
 const flow=sim.mode==='ambient'?7:sim.mode==='changeover'?.38:Math.max(.7,1.8-Math.min(sim.summary.pitches,60)*.014-Math.min(sim.summary.occupied,40)*.02);
 while(sim.spawnClock>=flow){sim.spawnClock-=flow;if(sim.cars.length<85)spawn(sim);}
 const finished=[];
 for(const car of [...sim.cars].sort((a,b)=>b.progress-a.progress)){
  const step=car.route[car.step],r=sim.byId.get(step.road);let move=r.speed*dt;
  for(const lead of sim.cars)if(lead!==car&&lead.route[lead.step].road===r.id&&lead.route[lead.step].forward===step.forward&&lead.progress>car.progress)move=Math.min(move,Math.max(0,lead.progress-car.progress-lead.length-10));
  const before=car.progress;car.progress=Math.min(r.length,car.progress+move);
  if(car.progress>=r.length){const next=car.route[car.step+1];if(!next){finished.push(car);sim.completed++;sim.totalDelay+=Math.max(0,sim.time-car.startedAt-car.freeTime);}else if(canEnter(sim,car,next)){car.step++;car.progress=0;}else car.progress=r.length-.01;}
  car.speed=Math.max(0,car.progress-before)/dt;if(car.speed<2)car.wait+=dt;
 }
 sim.cars=sim.cars.filter(c=>!finished.includes(c));
 }
 return sim;
}
function position(sim,car){
 const step=car.route[car.step],r=sim.byId.get(step.road);
 const a=sim.world.nodes[r.a],b=sim.world.nodes[r.b];
 const progress=car.progress/r.length,t=step.forward?progress:1-progress,u=1-t;
 let x=a[0]*u+b[0]*t,y=a[1]*u+b[1]*t,dx=b[0]-a[0],dy=b[1]-a[1];
 if(r.control?.length===2){
  const [c,d]=r.control;
  x=u*u*u*a[0]+3*u*u*t*c[0]+3*u*t*t*d[0]+t*t*t*b[0];
  y=u*u*u*a[1]+3*u*u*t*c[1]+3*u*t*t*d[1]+t*t*t*b[1];
  dx=3*(u*u*(c[0]-a[0])+2*u*t*(d[0]-c[0])+t*t*(b[0]-d[0]));
  dy=3*(u*u*(c[1]-a[1])+2*u*t*(d[1]-c[1])+t*t*(b[1]-d[1]));
 }
 if(!step.forward){dx=-dx;dy=-dy;}
 const lane=r.singleLane?0:4,length=Math.hypot(dx,dy)||1;
 return {x:x+dy/length*lane,y:y-dx/length*lane,angle:Math.atan2(dy,dx)*180/Math.PI};
}
function createPedestrians(world){
 const road=world.roads.find(road=>road.id==='shop-road');
 if(!road)return [];
 const centreY=world.nodes[road.a][1];
 const pairs=[['high-0','high-3'],['high-4','high-1'],['high-6','high-9']];
 return pairs.flatMap(([from,to],id)=>{
  const start=world.buildings.find(b=>b.id===from),end=world.buildings.find(b=>b.id===to);
  if(!start||!end)return [];
  const south=start.y>centreY;
  const kerb=centreY+(south?1:-1)*(road.width/2+road.pavement/2);
  const entrance=b=>[b.x+b.w/2,south?b.y-5:b.y+b.h+5];
  const a=entrance(start),b=entrance(end);
  return [{id,points:[a,[a[0],kerb],[b[0],kerb],b],speed:11+id*2,offset:37+id*69}];
 });
}
function pedestrianPosition(p,time){
 const parts=p.points.slice(1).map((end,i)=>distance(p.points[i],end));
 const total=parts.reduce((sum,length)=>sum+length,0);
 const pause=p.speed*2;
 const cycle=(time*p.speed+p.offset)%(2*(total+pause));
 let remaining=Math.max(0,Math.min(total,cycle<=total+pause?cycle:2*total+pause-cycle));
 for(let i=0;i<parts.length;i++){
  if(remaining<=parts[i]){
   const a=p.points[i],b=p.points[i+1],t=parts[i]?remaining/parts[i]:0;
   return {x:a[0]+(b[0]-a[0])*t,y:a[1]+(b[1]-a[1])*t};
  }
  remaining-=parts[i];
 }
 const [x,y]=p.points.at(-1);
 return {x,y};
}
function metrics(sim){const queued=sim.cars.filter(c=>c.speed<2&&c.wait>1).length;return {vehicles:sim.cars.length,queued,completed:sim.completed,meanDelay:sim.completed?Math.round(sim.totalDelay/sim.completed):0,pressure:queued>12?'High':queued>4?'Building':'Low'};}
const api={graph,route,parkSummary,createSimulation,advance,signal,position,createPedestrians,pedestrianPosition,metrics};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.VillageWorld=api;
})(typeof globalThis!=='undefined'?globalThis:this);
