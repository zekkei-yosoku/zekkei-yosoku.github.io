/* Trial composition: drawing-surface anchor (legacy plane supported for numerical tests), exact topocentric solve and optional rise/set windows. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AstroNotesCandidateComposition=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const Surface=globalThis.AstroNotesTrialSurface||(typeof require==='function'?require('./scene-surface.js'):null);
const Core=()=>globalThis.AstroNotes||(()=>{throw Error('astronotes-core.js must load first');})();
const rad=Math.PI/180,DAY=86400000,R=6371008.8,Geo=()=>globalThis.AstroNotesTerrain||(typeof require==='function'?require('../../../astronotes-terrain.js'):null),inside=(r,p)=>Core().Geo.insideRing(r,p.longitude,p.latitude);
function valid(c,target){
 if(!c||![c.heightM,c.xM].every(Number.isFinite)||!['center','upper','lower'].includes(c.limb))return false;
 if(!c.basis)return c.heightM>=(target.groundM??0)&&c.heightM<=Math.max(...target.parts.map(p=>p.m));
 if(c.basis!=='scene-surface'||!Surface.compatible(c,target)||![c.eastM,c.northM].every(Number.isFinite))return false;
 const b=Surface.bounds({target});return !!b&&c.heightM>=b.heightMinM-.01&&c.heightM<=b.heightMaxM+.01&&c.eastM>=b.eastMinM-.01&&c.eastM<=b.eastMaxM+.01&&c.northM>=b.northMinM-.01&&c.northM<=b.northMaxM+.01;
}
function windowValid(w){return !w||w.kind==='none'||(['rise','set','both'].includes(w.kind)&&[w.beforeMin,w.afterMin].every(n=>Number.isFinite(n)&&n>=0&&n<=1440));}
function day(at){return Core().Jst.dayStart(at);}
function limb(st,kind){return kind==='upper'?(st.upperAltitude??st.apparentAltitude+st.angularRadius):kind==='lower'?(st.lowerAltitude??st.apparentAltitude-st.angularRadius):st.apparentAltitude;}
function directionAt(bodies,...args){return (typeof bodies.direction==='function'?bodies.direction:bodies.state).apply(bodies,args);}
const limbKind=kind=>kind==='onTop'?'lower':kind==='behind'?'upper':['lower','upper'].includes(kind)?kind:'center';
function anchorAt(obs,target,c){if(c.basis==='scene-surface')return Surface.anchor(target,c);const bearing=Geo().inverse(target.latitude,target.longitude,obs.latitude,obs.longitude).azimuth;
return {...(c.xM?Geo().destination(target.latitude,target.longitude,bearing+(c.xM<0?90:-90),Math.abs(c.xM)/1000):target),heightM:c.heightM};}
function geometry(obs,target,c,align){const anchor=anchorAt(obs,target,c),g=align.geometryFrom(obs,{...target,latitude:anchor.latitude,longitude:anchor.longitude,parts:[{id:'__surface',m:c.heightM}]},{eyeM:obs.eyeM??1.5,heightM:c.heightM});return {anchor,...g};}
const roadCache=new WeakMap();
function roadAt(data,p){let boxes=roadCache.get(data);if(!boxes){boxes=(data.features||[]).filter(f=>['2000','2010','2020'].includes(f.function)).map(f=>{const r=f.coordinatesLonLatHeight;
return {f,box:[Math.min(...r.map(v=>v[0])),Math.min(...r.map(v=>v[1])),Math.max(...r.map(v=>v[0])),Math.max(...r.map(v=>v[1]))]};});roadCache.set(data,boxes);}let result=null;
const k=Math.cos(p.latitude*rad),nearEdge=r=>Core().Geo.nearRingEdge(r,p,k,.1);
 for(const {f,box:b} of boxes)if(Core().Geo.inBox(p,b)&&inside(f.coordinatesLonLatHeight,p)&&!(f.interiorRingsLonLatHeight||[]).some(h=>inside(h,p))){if(!f.structureClassificationKnown||f.nonTerrainStructure)return null;
 if(!nearEdge(f.coordinatesLonLatHeight)&&!(f.interiorRingsLonLatHeight||[]).some(nearEdge))result=f;}
 return result;
}
// Upper-limb apparent altitude crossing flat 0 degrees. Not a terrain/building horizon.
function riseSet(body,start,end,obs,bodies){const f=t=>limb(bodies.state(body,t,{...obs,elevation:obs.elevation+(obs.eyeM??1.5)}),'upper'),out=[],edge=t=>{if(Math.abs(f(t))>1e-10)return;const derivative=f(t+1000)-f(t-1000);
if(Math.abs(derivative)>1e-10)out.push({at:t,kind:derivative>0?'rise':'set'});};edge(start);let at=start,previous=f(at);for(let t=Math.min(end,start+300000);at<end;t=Math.min(end,t+300000)){const v=f(t);if((previous>0)!==(v>0)){let lo=at,hi=t;for(let i=0;i<30&&hi-lo>100;i++){const mid=(lo+hi)/2;
if((f(mid)>0)===(previous>0))lo=mid;else hi=mid;}out.push({at:(lo+hi)/2,kind:v>previous?'rise':'set'});}at=t;previous=v;}edge(end);return out.sort((a,b)=>a.at-b.at).filter((e,i,a)=>!i||Math.abs(e.at-a[i-1].at)>200||e.kind!==a[i-1].kind);}
function inWindow(at,w,events){return !w||w.kind==='none'||events.some(e=>(w.kind==='both'||e.kind===w.kind)&&at>=e.at-w.beforeMin*60000&&at<=e.at+w.afterMin*60000);}
function windowEvents(plan,obs,bodies){const w=plan.timeWindow;if(!windowValid(w))throw Error('invalid-time-window');if(!w||w.kind==='none')return [];const start=day(plan.at);return riseSet(plan.body,start-w.afterMin*60000,start+DAY+w.beforeMin*60000,obs,bodies);}
function screenAnchor({azimuth,altitude,obs,target,align,eyeM=1.5}){
 const base=Geo().inverse(obs.latitude,obs.longitude,target.latitude,target.longitude),d=base.km*1000,k=globalThis.AstroNotesAtmosphere?.targetK?.()??7/6,diff=Core().Geo.angleDiff;let xM=d*Math.tan(diff(azimuth,base.azimuth)*rad),anchor;
 for(let i=0;i<8;i++){anchor=anchorAt(obs,target,{heightM:0,xM});const g=Geo().inverse(obs.latitude,obs.longitude,anchor.latitude,anchor.longitude),error=diff(g.azimuth,azimuth);if(Math.abs(error)<1e-8)break;
 const shifted=anchorAt(obs,target,{heightM:0,xM:xM+1}),q=Geo().inverse(obs.latitude,obs.longitude,shifted.latitude,shifted.longitude),slope=diff(q.azimuth,g.azimuth);if(!Number.isFinite(slope)||Math.abs(slope)<1e-10)return {heightM:NaN,xM:NaN};xM-=error/slope;}
 anchor=anchorAt(obs,target,{heightM:0,xM});const distance=Geo().inverse(obs.latitude,obs.longitude,anchor.latitude,anchor.longitude).km*1000;const radius=R*k,theta=distance/radius;return {heightM:(radius+obs.elevation+eyeM)/(Math.cos(theta)-Math.tan(altitude*rad)*Math.sin(theta))-radius,xM};
}
function make({align,bodies,terrain,sidewalks,yieldTask=typeof AstroNotesLibrary==='object'&&AstroNotesLibrary.pause||(()=>new Promise(r=>setTimeout(r,0)))}){
 const pathCache=new Map();
 function guesses(plan,seed){const start=day(plan.at),key=plan.body+','+start+','+(plan.atmosphere||'');let path=pathCache.get(key);if(!path){path=[];const ref={latitude:35.68626,longitude:139.73068,elevation:30};for(let t=start;t<start+DAY;t+=120000){const s=bodies.state(plan.body,t,ref);
 path.push({at:t,azimuth:s.azimuth});}pathCache.set(key,path);while(pathCache.size>4)pathCache.delete(pathCache.keys().next().value);
 }const bearing=Geo().inverse(seed.latitude,seed.longitude,plan.target.latitude,plan.target.longitude).azimuth,diff=a=>Math.abs(Core().Geo.angleDiff(a,bearing)),ordered=path.slice().sort((a,b)=>diff(a.azimuth)-diff(b.azimuth)),out=[];
 for(const q of ordered){if(out.every(t=>Math.abs(t-q.at)>4*3600000))out.push(q.at);if(out.length===2)break;}return out;}
 async function solve(plan,seed){
  const c=plan.composition;if(!valid(c,plan.target)||!windowValid(plan.timeWindow))return {solutions:[],reason:'invalid-composition-or-time-window'};
  const D=Geo().inverse(plan.target.latitude,plan.target.longitude,seed.latitude,seed.longitude).km;if(!(D>.02&&D<=20))return {solutions:[],reason:'unsupported-distance'};
  const base=Geo().inverse(plan.target.latitude,plan.target.longitude,seed.latitude,seed.longitude).azimuth,start=day(plan.at),solutions=[];
  for(const at0 of guesses(plan,seed)){
   await yieldTask();let th=base,t=at0,ground=terrain.at(seed),failed=false,converged=false;if(!Number.isFinite(ground))continue;
   const at=(bearing,time,h)=>{const pos=Geo().destination(plan.target.latitude,plan.target.longitude,bearing,D),obs={...pos,elevation:h,eyeM:1.5},g=geometry(obs,plan.target,c,align),st=bodies.state(plan.body,time,{...obs,elevation:h+1.5}),xy=align.viewProjector(g.azimuth,g.angle)(st.azimuth,
   limb(st,c.limb));return xy?{residual:xy,obs,g,st}:null;};
   for(let round=0;round<5;round++){
    converged=false;
    for(let i=0;i<40;i++){
     const q=at(th,t,ground);if(!q){failed=true;break;}if(Math.hypot(...q.residual)<.0005){converged=true;break;}
     const dh=3/(D*1000)/rad,dt=5000,a=at(th+dh,t,ground),b=at(th,t+dt,ground);if(!a||!b){failed=true;break;}
     const j00=(a.residual[0]-q.residual[0])/dh,j01=(b.residual[0]-q.residual[0])/dt,j10=(a.residual[1]-q.residual[1])/dh,j11=(b.residual[1]-q.residual[1])/dt,det=j00*j11-j01*j10;if(!Number.isFinite(det)||Math.abs(det)<1e-16){failed=true;break;}
     const dth=-(j11*q.residual[0]-j01*q.residual[1])/det,dtime=-(-j10*q.residual[0]+j00*q.residual[1])/det,s=Math.min(1,20/Math.max(1e-9,Math.abs(dth)),1800000/Math.max(1,Math.abs(dtime)));th+=dth*s;t+=dtime*s;if(t<start-3600000||t>start+DAY+3600000){failed=true;break;}
    }
    if(failed||!converged)break;const q=at(th,t,ground);if(!q){failed=true;break;}const next=terrain.at(q.obs);if(!Number.isFinite(next)){failed=true;break;}if(Math.abs(next-ground)<.02){ground=next;break;}ground=next;
   }
   if(failed||!converged||t<start||t>=start+DAY)continue;const q=at(th,t,ground);if(!q)continue;const actual=terrain.at(q.obs);if(!Number.isFinite(actual)||Math.abs(actual-ground)>.02||Math.hypot(...q.residual)>.002||limb(q.st,'upper')<=0)continue;
   const road=roadAt(sidewalks,q.obs);if(!road)continue;const times=windowEvents(plan,q.obs,bodies);if(!inWindow(t,plan.timeWindow,times))continue;
   if(solutions.some(s=>Geo().distanceKm(s.observer.latitude,s.observer.longitude,q.obs.latitude,q.obs.longitude)<.001&&Math.abs(s.event.at-t)<1000))continue;
   const next=bodies.state(plan.body,t+60000,{...q.obs,elevation:ground+1.5}),event={at:t,intersects:true,side:next.apparentAltitude<q.st.apparentAltitude?'set':'rise',matchMode:'overlap',partId:'__whole',composition:{...c},compositionResidualDeg:Math.hypot(...q.residual),
   sunAltitude:bodies.state('sun',t,{...q.obs,elevation:ground+1.5}).apparentAltitude};
   solutions.push({observer:{...q.obs,sourceId:road.sourceId,polygonId:road.polygonId,structureClassificationKnown:true,nonTerrainStructure:false},anchor:q.g.anchor,geometry:{...q.g,topM:c.heightM},event});
  }
  return {solutions,reason:solutions.length?'composition-solutions':'no-solved-walkway-point'};
 }
 return {solve};
}
// Generic opportunity search. The old inverse solver above is kept for its
// surveyed drawing-surface workflow. These functions never certify visibility.
// A search evaluates the same civil day at hundreds of points. Preserve the
// Intl boundary search for DST and historical offsets while sharing its result.
const dayFormats=new Map(),dayRanges=new Map();
function timeRange(plan){
 const s=plan.timeSpec||{kind:'day'},kind=s.kind||'day';
 if(kind==='instant'){const at=s.at;return Number.isFinite(at)?{kind,start:at,end:at}:null;}
 if(kind==='window')return Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>=s.start?{kind,start:s.start,end:s.end}:null;
 if(kind!=='day')return null;
 const zone=s.timezone||'Asia/Tokyo',at=Number.isFinite(s.at)?s.at:plan.at;
 try{
  let format=dayFormats.get(zone);
  if(!format){
   format=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
   dayFormats.set(zone,format);if(dayFormats.size>8)dayFormats.delete(dayFormats.keys().next().value);
  }
  const ymd=t=>{const p=Object.fromEntries(format.formatToParts(t).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
  const date=s.date||(Number.isFinite(at)?ymd(at):null);if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return null;
  const cacheKey=JSON.stringify([zone,date]),cached=dayRanges.get(cacheKey);
  if(cached)return {...cached};
  const nominal=Date.parse(date+'T00:00:00Z');if(!Number.isFinite(nominal)||new Date(nominal).toISOString().slice(0,10)!==date)return null;
  const next=new Date(nominal+DAY).toISOString().slice(0,10),boundary=label=>{let lo=nominal-2*DAY,hi=nominal+3*DAY;while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(ymd(mid)<label)lo=mid;else hi=mid;}return hi;};
  const start=boundary(date),exclusive=boundary(next);
  if(ymd(start)!==date||exclusive<=start)return null;
  const range={kind,start,end:exclusive-1,timezone:zone};
  dayRanges.set(cacheKey,range);if(dayRanges.size>64)dayRanges.delete(dayRanges.keys().next().value);
  return {...range};
 }catch{return null;}
}
function targetInput(t){
 if(!t||![t.latitude,t.longitude].every(Number.isFinite)||Math.abs(t.latitude)>90||Math.abs(t.longitude)>180)return null;
 if(t.parts?.some(p=>Number.isFinite(p.m)))return t;
 if(Number.isFinite(t.groundM)&&Number.isFinite(t.targetHeightM))return {...t,parts:[{id:'tip',m:t.groundM+t.targetHeightM}]};
 return null;
}
function nearPolicy(plan,bodies,state){
 const disc=bodies.definition?.(plan.body)?.limbs??['sun','moon'].includes(plan.body);
 const radius=Number.isFinite(state.angularRadius)?state.angularRadius:NaN;
 return {disc,radius,tolerance:disc?2*radius:(bodies.nearAngle?.(plan.body)??.5)};
}
const horizonAt=eye=>eye>0?-Math.acos(R/(R+eye))/rad:0;
// Every apparent altitude at a fixed azimuth projects onto the same line.
// The line equation comes from the azimuth plane's normal in the target's tangent basis.
function azimuthDistance(box,g,azimuth){
 const delta=(azimuth-g.azimuth)*rad,alt=g.angle*rad;
 const x=Math.cos(delta),y=Math.sin(alt)*Math.sin(delta),c=-Math.cos(alt)*Math.sin(delta)/rad;
 const lo=c+Math.min(x*box.minX,x*box.maxX)+Math.min(y*box.minY,y*box.maxY);
 const hi=c+Math.max(x*box.minX,x*box.maxX)+Math.max(y*box.minY,y*box.maxY);
 return Math.max(0,lo,-hi)/Math.hypot(x,y);
}
// A negative result leaves the normal solver in charge. Only a single instant
// with no surface search or rise/set window has no unsampled positions or times.
function definiteAngularMiss(plan,observer,{align,bodies}={}){
 if(plan?.timeSpec?.kind!=='instant'||!Number.isFinite(plan.timeSpec.at)||plan.composition||plan.compositionInvalid||plan.strict||
  plan.profile==='summit-contact'||plan.target?.rim||!windowValid(plan.timeWindow)||(plan.timeWindow?.kind&&plan.timeWindow.kind!=='none'))return false;
 const target=targetInput(plan.target),partId=plan.partId==='__whole'?null:plan.partId;
 if(!target||!align||!bodies||![observer?.latitude,observer?.longitude].every(Number.isFinite))return false;
 const elevation=Number.isFinite(observer.standingElevationM)?observer.standingElevationM:
  Number.isFinite(observer.surfaceElevationM)?observer.surfaceElevationM:observer.elevation;
 const eyeM=observer.eyeM??observer.eyeHeightAGL??1.5;
 if(!Number.isFinite(elevation)||!Number.isFinite(eyeM)||eyeM<0)return false;
 const point={...observer,elevation,eyeM},eye=elevation+eyeM;
 try{
  if(bodies.definition&&!bodies.definition(plan.body))return false;
  const g=align.geometryFrom(point,target,{partId,eyeM});
  if(!g||![g.azimuth,g.angle,g.topM,g.distanceKm].every(Number.isFinite))return false;
  // Weather data can arrive during the detailed checks in auto mode. Azimuth
  // and the body's angular radius are independent of those refraction updates.
  const auto=globalThis.AstroNotesAtmosphere?.mode?.()==='auto';
  const state=bodies.state(plan.body,plan.timeSpec.at,{...point,elevation:eye},{refraction:!auto}),policy=nearPolicy(plan,bodies,state);
  if(![state.azimuth,policy.radius,policy.tolerance].every(Number.isFinite)||policy.radius<0)return false;
  let xy;
  if(!auto){
   if(!Number.isFinite(state.apparentAltitude))return false;
   const upper=state.upperAltitude??state.apparentAltitude+policy.radius;
   if(Number.isFinite(upper)&&upper<horizonAt(eye))return true;
   xy=align.viewProjector(g.azimuth,g.angle)(state.azimuth,state.apparentAltitude);
   if(!xy)return true;
   if(!xy.every(Number.isFinite))return false;
  }
  // The origin is the solver's fallback if no outline projects into usable rings.
  const box=partId?{minX:0,minY:0,maxX:0,maxY:0}:align.outlineScreenBounds?.(point,target,g,{eyeM});
  if(!box||![box.minX,box.minY,box.maxX,box.maxY].every(Number.isFinite)||
   box.minX>0||box.minY>0||box.maxX<0||box.maxY<0)return false;
  if(auto){
   const distance=azimuthDistance(box,g,state.azimuth);
   return Number.isFinite(distance)&&Math.max(0,Math.atan(distance*rad)/rad-policy.radius)>policy.tolerance+1e-6;
  }
  if(!partId){
   const [x,y]=xy,dx=Math.max(0,box.minX-x,x-box.maxX),dy=Math.max(0,box.minY-y,y-box.maxY);
   const lowerAngle=Math.atan(Math.hypot(dx,dy)*rad)/rad;
   return Math.max(0,lowerAngle-policy.radius)>policy.tolerance+1e-6;
  }
  const angle=Math.atan(Math.hypot(...xy)*rad)/rad,gap=Math.max(0,angle-policy.radius);
  const below=angle>policy.radius&&xy[1]<0&&Math.abs(xy[1])>Math.abs(xy[0]);
  return below||gap>policy.tolerance+1e-10;
 }catch{return false;}
}
// The whole path of a day (or a window) against the target's box, before anything is read about the place. true only
// when no moment can come near enough: PATH_STEP pieces are taken as boxes of their two ends, widened by what the place
// may still move (moveM towards the target, as much up) and by what refraction may still change.
const PATH_STEP=150000,PATH_BLOCK=4;
const refractionSlack=altitude=>altitude<3?1:altitude<10?.3:.1;
function definitePathMiss(plan,observer,{align,bodies,moveM=0}={}){
 const range=timeRange(plan);
 if(!range||range.kind==='instant'||!(range.end>range.start)||plan.composition||plan.compositionInvalid||plan.strict||plan.profile==='summit-contact'||
  plan.target?.rim||!windowValid(plan.timeWindow))return false;
 const target=targetInput(plan.target),partId=plan.partId==='__whole'?null:plan.partId,eyeM=observer?.eyeM;
 // The same floor the full solution stands on (opportunities).
 const elevation=[observer?.standingElevationM,observer?.surfaceElevationM,observer?.elevation].find(Number.isFinite);
 if(!target||!align||!bodies||![observer?.latitude,observer?.longitude,elevation,eyeM].every(Number.isFinite))return false;
 try{
  if(bodies.definition&&!bodies.definition(plan.body))return false;
  const at0={...observer,elevation},g=align.geometryFrom(at0,target,{partId,eyeM}),eye={...observer,elevation:elevation+eyeM};
  if(!g||![g.azimuth,g.angle,g.distanceKm].every(Number.isFinite)||g.distanceKm*1000<Math.max(1000,moveM*5))return false;
  const box=partId?{minX:0,minY:0,maxX:0,maxY:0}:align.outlineScreenBounds?.(at0,target,g,{eyeM});
  if(!box||![box.minX,box.minY,box.maxX,box.maxY].every(Number.isFinite)||
   box.minX>0||box.minY>0||box.maxX<0||box.maxY<0)return false;
  // Nearer: the box grows about its anchor and the anchor rises. Higher: the anchor sinks.
  const metres=g.distanceKm*1000-moveM,grow=moveM/metres,lift=Math.abs(g.angle)*grow+.05,sink=lift+Math.atan(moveM/metres)/rad;
  // The place moves towards the target's own position: a part that stands beside it also turns sideways.
  const beside=Math.max(0,...(target.parts||[]).filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)).map(p=>
   Math.hypot(p.latitude-target.latitude,(p.longitude-target.longitude)*Math.cos(target.latitude*rad))*111320));
  const turn=Math.atan(beside*moveM/(metres*(metres+moveM)))/rad*1.1+.05;
  const minX=box.minX*(1+grow)-turn,maxX=box.maxX*(1+grow)+turn,minY=box.minY*(1+grow)-sink,maxY=box.maxY*(1+grow)+lift;
  const project=align.viewProjector(g.azimuth,g.angle),count=Math.ceil((range.end-range.start)/PATH_STEP),rows=new Map();
  const at=i=>{
   if(rows.has(i))return rows.get(i);
   const st=directionAt(bodies,plan.body,Math.min(range.end,range.start+i*PATH_STEP),eye),{radius,tolerance}=nearPolicy(plan,bodies,st);
   if(![st.azimuth,st.apparentAltitude,radius,tolerance].every(Number.isFinite))throw Error('path-unknown');
   const row={turn:Math.abs(AstroNotes.Geo.angleDiff(st.azimuth,g.azimuth)),altitude:st.apparentAltitude,near:radius+tolerance,xy:project(st.azimuth,st.apparentAltitude)};
   rows.set(i,row);return row;
  };
  for(let i=0;i<count;i+=PATH_BLOCK){
   const end=Math.min(count,i+PATH_BLOCK),from=at(i),to=at(end);
   // Far to the side at both ends. A body high in the sky turns too fast for this shortcut.
   if(from.turn>30&&to.turn>30&&Math.max(from.altitude,to.altitude)<65)continue;
   for(let j=i;j<end;j++){
    const a=at(j),b=at(j+1);if(!a.xy&&!b.xy)continue;if(!a.xy||!b.xy)return false;
    const slack=refractionSlack(Math.min(a.altitude,b.altitude));
    const dx=Math.max(0,minX-Math.max(a.xy[0],b.xy[0]),Math.min(a.xy[0],b.xy[0])-maxX);
    const dy=Math.max(0,minY-Math.max(a.xy[1],b.xy[1])-slack,Math.min(a.xy[1],b.xy[1])-maxY-slack);
    if(Math.atan(Math.hypot(dx,dy)*rad)/rad<=Math.max(a.near,b.near)+.05)return false;
   }
  }
  return true;
 }catch{return false;}
}
// One point evaluation asks this thousands of times against the same projected outline (2026-11-11: about half the
// search time on a phone). The rings are flattened with their boxes once; a ring whose box is no nearer than the
// best edge so far cannot hold a nearer edge, so the answer is the same as checking every edge.
const flatRings=new WeakMap();
function flat(polygons){
 let rings=flatRings.get(polygons);if(rings)return rings;
 rings=polygons.map(ring=>{const n=ring.length,xs=new Float64Array(n),ys=new Float64Array(n);let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let i=0;i<n;i++){const x=ring[i][0],y=ring[i][1];xs[i]=x;ys[i]=y;if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}return {n,xs,ys,minX,minY,maxX,maxY};});
 flatRings.set(polygons,rings);return rings;
}
// Keep the existing small groups of projected rings. A hierarchy bounds whole
// groups so a query need not scan every group before reaching nearby edges.
const clusterCache=new WeakMap();
function groupTree(groups){
 if(groups.length===1)return groups[0];
 const box={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
 for(const g of groups){
  box.minX=Math.min(box.minX,g.minX);box.minY=Math.min(box.minY,g.minY);
  box.maxX=Math.max(box.maxX,g.maxX);box.maxY=Math.max(box.maxY,g.maxY);
 }
 const byX=box.maxX-box.minX>=box.maxY-box.minY;
 groups.sort(byX?(a,b)=>(a.minX+a.maxX)-(b.minX+b.maxX):(a,b)=>(a.minY+a.maxY)-(b.minY+b.maxY));
 const mid=Math.floor(groups.length/2);
 return {...box,left:groupTree(groups.slice(0,mid)),right:groupTree(groups.slice(mid))};
}
function outlineClusters(polygons,rings){
 if(clusterCache.has(polygons))return clusterCache.get(polygons);
 const byCentre=axis=>(a,b)=>(rings[a]['min'+axis]+rings[a]['max'+axis])-(rings[b]['min'+axis]+rings[b]['max'+axis])||a-b;
 const order=rings.map((r,i)=>i).sort(byCentre('X')),groups=[];
 for(let k=0;k<order.length;k+=32){
  const members=order.slice(k,k+32).sort(byCentre('Y'));
  for(let m=0;m<members.length;m+=8){const ids=members.slice(m,m+8);let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
   for(const i of ids){const r=rings[i];if(r.minX<minX)minX=r.minX;if(r.maxX>maxX)maxX=r.maxX;if(r.minY<minY)minY=r.minY;if(r.maxY>maxY)maxY=r.maxY;}
   groups.push({ids,minX,minY,maxX,maxY});
  }
 }
 const tree=groups.length?groupTree(groups):null;
 clusterCache.set(polygons,tree);return tree;
}
function outsideBox(x,y,b){return x<b.minX||x>b.maxX||y<b.minY||y>b.maxY;}
function insideTree(x,y,node,rings){
 if(outsideBox(x,y,node))return false;
 if(!node.ids)return insideTree(x,y,node.left,rings)||insideTree(x,y,node.right,rings);
 for(const i of node.ids){
  const r=rings[i];if(outsideBox(x,y,r))continue;
  const {n,xs,ys}=r;let on=false;
  for(let a=0,b=n-1;a<n;b=a++)if((ys[a]>y)!==(ys[b]>y)&&x<(xs[b]-xs[a])*(y-ys[a])/(ys[b]-ys[a])+xs[a])on=!on;
  if(on)return true;
 }
 return false;
}
function closestPoint(p,polygons){
 const px=p[0],py=p[1],rings=flat(polygons),tree=outlineClusters(polygons,rings);
 if(!tree)return {point:[0,0],distance:Infinity};
 if(insideTree(px,py,tree,rings))return {point:p,distance:0};
 let distance=Infinity,nx=0,ny=0,bestRing=Infinity,bestEdge=Infinity;
 const gap=b=>Math.hypot(Math.max(b.minX-px,0,px-b.maxX),Math.max(b.minY-py,0,py-b.maxY));
 const visit=(node,bound)=>{
  // Equal-distance branches still compete by the original ring and edge order.
  if(bound>distance)return;
  if(!node.ids){
   const left=gap(node.left),right=gap(node.right);
   if(left<=right){visit(node.left,left);visit(node.right,right);}
   else{visit(node.right,right);visit(node.left,left);}
   return;
  }
  for(const ri of node.ids){
   const r=rings[ri];if(gap(r)>distance)continue;
   const {n,xs,ys}=r;
   for(let i=0;i<n;i++){
    const k=i+1===n?0:i+1,ax=xs[i],ay=ys[i],dx=xs[k]-ax,dy=ys[k]-ay,u=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy||1)));
    const qx=ax+u*dx,qy=ay+u*dy,d=Math.hypot(px-qx,py-qy);
    if(d<distance||bestRing<Infinity&&d===distance&&(ri<bestRing||ri===bestRing&&i<bestEdge)){distance=d;nx=qx;ny=qy;bestRing=ri;bestEdge=i;}
   }
  }
 };
 visit(tree,gap(tree));
 return {point:[nx,ny],distance};
}
const sameRidgeRaw=(prepared,raw)=>raw===prepared.raw&&raw.length===prepared.slots.length&&prepared.slots.every((p,i)=>Object.is(p.latitude,raw[i].latitude)&&Object.is(p.longitude,raw[i].longitude)&&Object.is(p.heightM,raw[i].m??raw[i].heightM));
// A model owns one active request context, never one cache per retained search
// session. Old async owners keep only a retired handle after key/clear changes.
function createRidgeContext({capacity=8192}={}){
 capacity=Math.max(1,Math.min(8192,Math.floor(Number.isFinite(capacity)?capacity:8192)));
 const rows=new Map(),rangeRows=new Map();let binding=null,epoch=0,retired=false,hits=0,rangeHits=0,misses=0,builds=0;
 const reset=()=>{rows.clear();rangeRows.clear();binding=null;epoch++;};
 const copy=p=>({anchor:{...p.anchor},geometry:{...p.geometry},relative:p.relative});
 const usable=p=>p&&[p.anchor?.latitude,p.anchor?.longitude,p.anchor?.heightM,p.geometry?.distanceKm,p.geometry?.azimuth,p.geometry?.angle,p.geometry?.topM,p.relative].every(Number.isFinite);
 const keyOf=values=>values.every(Number.isFinite)?values.map(n=>Object.is(n,-0)?'-0':String(n)).join('|'):null;
 return {retire(){retired=true;reset();},stats:()=>({size:rows.size,rangeRows:rangeRows.size,capacity,retired,hits,rangeHits,misses,builds}),forOwner:(current=()=>true)=>({prepare(target,align,observer){
  if(retired||current()===false)return null;
  const geo=Geo();if(!align.prepareRidgeObserver||!geo.prepareInverseRegion||!align.prepareRidgeObserver(observer)){reset();return null;}
  const raw=target.rim?.points||align.rimPoints?.(target.rim),signature=[target,target.rim,align,geo,align.geometryFrom,align.rimPoints,align.prepareRidgeObserver,geo.inverse,geo.prepareInverseRegion,target.rim?.latitude??target.latitude,target.rim?.longitude??target.longitude];
  if(!binding||!signature.every((v,i)=>Object.is(v,binding.signature[i]))||!sameRidgeRaw(binding.prepared,raw)){
   reset();const prepared=prepareRidge(target,align,observer);if(!prepared)return null;binding={signature,prepared};builds++;
  }
  const token=epoch,active=()=>!retired&&token===epoch&&current()!==false;
  const forget=key=>{const old=rows.get(key);if(old&&rangeRows.get(old.base)===old)rangeRows.delete(old.base);rows.delete(key);};
  const memo={invalidate(){if(active())reset();},reader(values){const prefix=keyOf(values);if(prefix===null)return null;const base=prefix+'|';return {
   key:az=>Number.isFinite(az)?base+(Object.is(az,-0)?'-0':String(az)):null,
   get(key,q){if(!active()||key===null)return null;let entry=rows.get(key);
    if(entry)hits++;else{const candidate=rangeRows.get(base),c=candidate?.certificate;if(c&&c.lo<q&&q<c.hi){entry=candidate;rangeHits++;}else{misses++;return null;}}
    rows.delete(entry.key);rows.set(entry.key,entry);return {row:copy(entry.row),certificate:entry.certificate&&{...entry.certificate}};
   },
   put(key,p,certificate){if(!active()||key===null||!usable(p))return;forget(key);const entry={key,base,row:copy(p),certificate:certificate&&{...certificate}};rows.set(key,entry);if(certificate)rangeRows.set(base,entry);
    while(rows.size>capacity)forget(rows.keys().next().value);
   }
  };}};
  return {...binding.prepared,memo};
 }})};
}
// Fixed anchor terms and the tree belong to one opportunity solve, or its
// current request context. No rounded key crosses solves.
function prepareRidge(target,align,observer){
 const geo=Geo();if(!align.prepareRidgeObserver||!geo.prepareInverseRegion||!observer||!align.prepareRidgeObserver(observer))return null;
 const raw=target.rim?.points||align.rimPoints?.(target.rim);if(!Array.isArray(raw)||!raw.length)return null;
 const slots=raw.map(p=>{const latitude=p.latitude,longitude=p.longitude,heightM=p.m??p.heightM,valid=[latitude,longitude,heightM].every(Number.isFinite);
  return {latitude,longitude,heightM,valid,anchor:valid?{latitude,longitude,heightM}:null};});
 const ids=[];for(let i=0;i<slots.length;i++)if(slots[i].valid){if(Math.abs(slots[i].latitude)>90||Math.abs(slots[i].longitude)>180)return null;ids.push(i);}
 if(!ids.length)return null;
 const make=list=>{if(list.length<=8)return {ids:list,region:geo.prepareInverseRegion(list.map(i=>slots[i].anchor))};
  let minLat=Infinity,maxLat=-Infinity,minLon=Infinity,maxLon=-Infinity;
  for(const i of list){const p=slots[i];minLat=Math.min(minLat,p.latitude);maxLat=Math.max(maxLat,p.latitude);minLon=Math.min(minLon,p.longitude);maxLon=Math.max(maxLon,p.longitude);}
  const axis=maxLat-minLat>maxLon-minLon?'latitude':'longitude';list=list.slice().sort((a,b)=>slots[a][axis]-slots[b][axis]||a-b);const middle=list.length>>>1,left=make(list.slice(0,middle)),right=make(list.slice(middle));
  return {left,right,region:left.region&&right.region?geo.prepareInverseRegion([left.region,right.region]):null};
 };
 return {raw,slots,ids,tree:make(ids)};
}
// A final DFS partition (visited leaves plus pruned frontier) certifies only
// an open interval selecting the same exact row. Unknown/crossing bounds and
// close left bearings refuse reuse: far-away rounded distances could tie and
// favour the earlier row. One-nanodegree inward slack protects finite edges;
// output geometry and the original bin/tie comparison remain unchanged.
function certifyRidgeRange(q,bin,selected,ids,row,frontier,visible){
 if(!(q> -180&&q<180))return null;const p=row(selected),s=p.relative,eps=1e-9;let lo=-180,hi=180;
 const exclude=(a,b)=>{if(q<a)hi=Math.min(hi,a-eps);else if(q>b)lo=Math.max(lo,b+eps);else return false;return true;};
 if(visible){
  lo=Math.max(lo,s-bin+eps);hi=Math.min(hi,s+bin-eps);
  for(const i of ids){if(i===selected)continue;const r=row(i);if(!r)continue;
   if(r.geometry.angle>p.geometry.angle||r.geometry.angle===p.geometry.angle&&(r.relative<s||r.relative===s&&i<selected))if(!exclude(r.relative-bin,r.relative+bin))return null;
  }
  for(const arcs of frontier){if(!arcs)return null;for(const [a,b]of arcs)if(!exclude(a-bin,b+bin))return null;}
 }else{
  const lower=x=>{if(!(s-x>eps))return false;lo=Math.max(lo,(s+x)/2+eps);return true;};
  const upper=x=>{if(!(x>s))return false;hi=Math.min(hi,(s+x)/2-eps);return true;};
  for(const i of ids){if(i===selected)continue;const r=row(i);if(!r)continue;
   if(r.relative<s){if(!lower(r.relative))return null;}else if(r.relative>s){if(!upper(r.relative))return null;}else if(i<selected)return null;
  }
  for(const arcs of frontier){if(!arcs)return null;for(const [a,b]of arcs){if(b<s){if(!lower(b))return null;}else if(a>s){if(!upper(a))return null;}else return null;}}
  if(q<s)hi=Math.min(hi,s-bin-eps);else if(q>s)lo=Math.max(lo,s+bin+eps);else return null;
 }
 return lo<q&&q<hi?{lo,hi}:null;
}
function lazyRidge(observer,target,align,prepared,center,bin){
 if(!prepared||![center.km,center.azimuth,bin].every(Number.isFinite)||bin<0)return null;
 const raw=target.rim?.points||align.rimPoints?.(target.rim),reader=align.prepareRidgeObserver?.(observer);
 if(!sameRidgeRaw(prepared,raw)||!reader?.bearingIntervals||reader.inverse!==Geo().inverse){prepared.memo?.invalidate();return null;}
 const memo=Array.isArray(reader.cacheKey)&&reader.cacheKey.length===5&&reader.cacheKey.every(Number.isFinite)?prepared.memo?.reader([...reader.cacheKey,center.km,center.azimuth,bin]):null;let certificate=null,certifiedRow=null;
 const difference=Core().Geo.angleDiff,padding=1e-9,rows=new Map(),regions=new Map();let materialized=null;
 const row=i=>{if(!rows.has(i)){const anchor=prepared.slots[i].anchor,geometry=reader.geometry(anchor);rows.set(i,Number.isFinite(geometry?.angle)?{anchor:{...anchor},geometry,relative:difference(geometry.azimuth,center.azimuth)}:null);}return rows.get(i);};
 const all=()=>materialized||=prepared.ids.map(i=>({row:row(i),ordinal:i})).filter(p=>p.row).sort((a,b)=>a.row.relative-b.row.relative||a.ordinal-b.ordinal).map(p=>p.row);
 const earlier=(i,j)=>{const a=row(i),b=row(j);return a.relative<b.relative||a.relative===b.relative&&i<j;};
 const intervals=node=>{if(regions.has(node))return regions.get(node);const arcs=node.region?reader.bearingIntervals(node.region):null;let found=null;
  if(arcs?.length){found=[];for(const a of arcs){if(![a.azimuth,a.marginDeg].every(Number.isFinite)||a.marginDeg<0||a.marginDeg>=180){found=null;break;}
   const r=difference(a.azimuth,center.azimuth),lo=r-a.marginDeg,hi=r+a.marginDeg;
   if(lo< -180)found.push([-180,hi],[lo+360,180]);else if(hi>=180)found.push([lo,180],[-180,hi-360]);else found.push([lo,hi]);
  }}regions.set(node,found);return found;};
 const distanceBound=(node,q)=>{const list=intervals(node);if(!list)return 0;let d=Infinity;for(const [a,b]of list)d=Math.min(d,q<a?a-q:q>b?q-b:0);return d;};
 // Canonical finite point geometry is expected. Preserve eager null handling
 // if its first valid anchor cannot provide a usable geometry.
 if(!row(prepared.ids[0])||!Number.isFinite(row(prepared.ids[0]).relative))return null;
 return {get points(){return all();},at:azimuth=>{
  const q=difference(azimuth,center.azimuth);if(materialized||!Number.isFinite(q))return ridgeAt(all(),q,bin,all().every(p=>Number.isFinite(p.relative)));
  if(certificate&&certificate.lo<q&&q<certificate.hi){return certifiedRow;}
  // The immutable observer prefix is prepared once, not stringified per query.
  const memoKey=memo?.key(azimuth),hit=memoKey&&memo.get(memoKey,q);if(hit){certificate=hit.certificate;certifiedRow=hit.row;return hit.row;}
  const checked=[],frontier=[];
  let visible=null,closest=null,best=Infinity;
  const consider=i=>{const p=row(i);if(!p)return;checked.push(i);const d=Math.abs(p.relative-q);
   if(closest===null||d<best||d===best&&earlier(i,closest)){closest=i;best=d;}
   if(d<=bin&&(visible===null||p.geometry.angle>row(visible).geometry.angle||p.geometry.angle===row(visible).geometry.angle&&earlier(i,visible)))visible=i;
  };
  const visit=(node,limit,gap=distanceBound(node,q))=>{if(gap>limit()+padding){frontier.push(intervals(node));return;}
   if(node.ids){for(const i of node.ids)consider(i);return;}
   const a=distanceBound(node.left,q),b=distanceBound(node.right,q);
   if(a<=b){visit(node.left,limit,a);visit(node.right,limit,b);}else{visit(node.right,limit,b);visit(node.left,limit,a);}
  };
  const finish=(i,visible)=>{if(i===null)return null;const p=row(i);certificate=certifyRidgeRange(q,bin,i,checked,row,frontier,visible);certifiedRow=p;if(memoKey)memo.put(memoKey,p,certificate);return p;};
  visit(prepared.tree,()=>bin);if(visible!==null)return finish(visible,true);
  checked.length=0;frontier.length=0;visit(prepared.tree,()=>best);return finish(closest,false);
 }};
}
// The ridge is already sorted by relative bearing. Preserve the original
// subtraction and tie order at its bin edges; rounded angular buckets would
// change which summit point supplies the contact height.
function ridgeAt(points,relative,bin,ordered=true){
 if(!points.length)return null;
 if(!ordered||!Number.isFinite(relative)||!Number.isFinite(bin)||bin<0){
  let visible=null,closest=null;
  for(const p of points){if(!closest||Math.abs(p.relative-relative)<Math.abs(closest.relative-relative))closest=p;if(Math.abs(p.relative-relative)<=bin&&(!visible||p.geometry.angle>visible.geometry.angle))visible=p;}
  return visible||closest;
 }
 const lower=before=>{let lo=0,hi=points.length;while(lo<hi){const mid=(lo+hi)>>>1;if(before(points[mid].relative))lo=mid+1;else hi=mid;}return lo;};
 const first=lower(value=>value<relative&&Math.abs(value-relative)>bin);let visible=null;
 for(let i=first;i<points.length&&Math.abs(points[i].relative-relative)<=bin;i++){const p=points[i];if(!visible||p.geometry.angle>visible.geometry.angle)visible=p;}
 if(visible)return visible;
 const right=lower(value=>value<relative);if(!right)return points[0];
 // For equal bearings, the old forward scan kept the first point, including
 // when the nearest point lies just to the left of the query.
 const left=points[lower(value=>value<points[right-1].relative)];
 return right===points.length||Math.abs(left.relative-relative)<=Math.abs(points[right].relative-relative)?left:points[right];
}
function ridgeGeometry(observer,target,align,prepared=prepareRidge(target,align,observer)){
 const raw=target.rim?.points||align.rimPoints?.(target.rim);if(!Array.isArray(raw)||!raw.length)return null;
 const center=Geo().inverse(observer.latitude,observer.longitude,target.rim.latitude??target.latitude,target.rim.longitude??target.longitude),difference=Core().Geo.angleDiff;
 const bin=Math.atan(.015/Math.max(.001,center.km))/rad,lazy=lazyRidge(observer,target,align,prepared,center,bin);if(lazy)return lazy;
 const points=raw.filter(p=>[p.latitude,p.longitude,p.m??p.heightM].every(Number.isFinite)).map(p=>{const anchor={latitude:p.latitude,longitude:p.longitude,heightM:p.m??p.heightM},geometry=align.geometryFrom(observer,{...target,...anchor,rim:null,parts:[{id:'ridge',m:anchor.heightM}]},{
 heightM:anchor.heightM,eyeM:observer.eyeM??1.5});return {anchor,geometry,relative:difference(geometry.azimuth,center.azimuth)};}).filter(p=>Number.isFinite(p.geometry?.angle)).sort((a,b)=>a.relative-b.relative);
 if(!points.length)return null;
 const ordered=points.every(p=>Number.isFinite(p.relative));
 return {points,at:azimuth=>ridgeAt(points,difference(azimuth,center.azimuth),bin,ordered)};
}
function standingDomain(point,sidewalks){
 const s=point.surfaceGeometry;
 if(s){
  const polygons=(s.polygons||[]).filter(p=>p?.[0]?.length>=3),lines=(s.lines||[]).filter(p=>p?.length>=2);
  const inPolygons=(rows,p)=>rows.some(r=>inside(r[0],p)&&!r.slice(1).some(h=>inside(h,p)));
  const within=s.within&&(Array.isArray(s.within)?s.within:[]).filter(p=>p?.[0]?.length>=3),allows=p=>!within||inPolygons(within,p);
  return {polygons,lines,contains:p=>inPolygons(polygons,p)&&allows(p),allows,metadata:{}};
 }
 const road=sidewalks&&roadAt(sidewalks,point);
 if(!sidewalks)return null;
 const eligible=(sidewalks.features||[]).filter(f=>['2000','2010','2020'].includes(f.function)&&f.structureClassificationKnown&&!f.nonTerrainStructure),named=eligible.filter(f=>point.polygonId?f.polygonId===point.polygonId:point.sourceId&&f.sourceId===point.sourceId),roads={
 features:road?[road]:named.length?named:eligible};
 // A legacy seed can be a distance/bearing hint outside every surveyed face.
 // Its solved point must still be on an actual surveyed face. Dynamic places
 // above always retain their individual surface instead of this legacy union.
 return {polygons:roads.features.map(f=>[f.coordinatesLonLatHeight,...(f.interiorRingsLonLatHeight||[])]),lines:[],contains:p=>!!roadAt(roads,p),metadata:{},metadataAt:p=>{const f=roadAt(roads,p);
 return f?{sourceId:f.sourceId,polygonId:f.polygonId,structureClassificationKnown:true,nonTerrainStructure:false}:{};}};
}
// Fair scheduling groups samples on the same mapped surface, not adjacent
// coordinates. This key does not certify that a solve or visibility is reusable.
function surfaceDomainKey(point){
 const shape=point?.surfaceGeometry;if(!shape)return null;
 const polygons=shape.polygons||[],lines=shape.lines||[],within=shape.within;
 if(!Array.isArray(polygons)||!Array.isArray(lines)||!polygons.length&&!lines.length)return null;
 const coordinate=p=>Array.isArray(p)&&p.length>=2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
 if(lines.some(line=>!Array.isArray(line)||line.length<2||!line.every(coordinate)))return null;
 const badPolygon=poly=>!Array.isArray(poly)||!poly.length||poly.some(ring=>!Array.isArray(ring)||ring.length<3||!ring.every(coordinate));
 if(polygons.some(badPolygon))return null;
 if(within&&(!Array.isArray(within)||within.some(badPolygon)))return null;
 const eye=point.eyeM??point.eyeHeightAGL??1.5;if(!Number.isFinite(eye)||eye<0)return null;
 const absolute=point.heightBasis==='constant-absolute-floor'||point.sourceEvidence?.heightBasis==='constant-absolute-floor';
 const floor=absolute?(point.standingElevationM??point.surfaceElevationM):Number.isFinite(point.surfaceAglM)?point.surfaceAglM:point.surfaceHeightM;
 if(!Number.isFinite(floor))return null;
 const source=[point.sourceId??null,point.surfaceId??null,point.polygonId??null];
 if(source.some(id=>id!==null&&typeof id!=='string')||!source.some(id=>typeof id==='string'&&id))return null;
 return JSON.stringify([source,polygons,lines,absolute,floor,eye,...(within?[within]:[])],(_key,value)=>Object.is(value,-0)?'-0':value);
}
// This is a constrained local inverse, not an exhaustive surface search. A
// line has no invented width; every trial position is parameterized on it.
async function surfaceInverse(plan,seed,range,timeSeeds,deps){
 const {align,bodies,terrain,groundAt,sidewalks,standingAt,isCurrent,yieldTask}=deps,domain=standingDomain(seed,sidewalks),solutions=[];
 if(!domain||!domain.polygons.length&&!domain.lines.length)return {solutions,attempted:false,calls:0};
 const limit=Math.max(1,Math.floor(deps.budget)),c=plan.composition,target=plan.target,eyeM=seed.eyeM??seed.eyeHeightAGL??1.5,groundCache=new Map(),ridgeCache=new Map(),ridgePrepared=!c&&target.rim?(deps.ridgePrepared||prepareRidge(target,align,seed)):null;
 let calls=0,exhausted=false,unknown=false,cancelled=false;
 async function at(pos,time){
  if(!isCurrent()){cancelled=true;return null;}if(calls>=limit){exhausted=true;return null;}if(calls++%48===0){await yieldTask();if(!isCurrent()){cancelled=true;return null;}}
  if(![pos.latitude,pos.longitude,time].every(Number.isFinite))return null;
  const key=pos.latitude.toFixed(8)+'/'+pos.longitude.toFixed(8);let ground=groundCache.get(key);
  if(ground===undefined){try{ground=groundAt?await groundAt(pos):await terrain?.at(pos);}catch{ground=null;}groundCache.set(key,ground);}
  if(!Number.isFinite(ground)){unknown=true;return null;}
  const agl=Number.isFinite(seed.surfaceAglM)?seed.surfaceAglM:Number.isFinite(seed.surfaceHeightM)?seed.surfaceHeightM:null;
  const absolute=seed.heightBasis==='constant-absolute-floor'||seed.sourceEvidence?.heightBasis==='constant-absolute-floor';
  const floor=absolute?(seed.standingElevationM??seed.surfaceElevationM):ground+(agl??0);
  if(!Number.isFinite(floor)){unknown=true;return null;}
  const observer={...seed,...pos,...domain.metadata,groundM:ground,groundKnown:true,elevation:floor,surfaceElevationM:floor,standingElevationM:floor,eyeM};
  try{
   const st=directionAt(bodies,plan.body,time,{...observer,elevation:floor+eyeM});let g=c?geometry(observer,target,c,align):align.geometryFrom(observer,target,{partId:plan.partId==='__whole'?null:plan.partId,eyeM});
   if(!c&&target.rim){let rim=ridgeCache.get(key);if(!rim){rim=ridgeGeometry(observer,target,align,ridgePrepared);if(rim)ridgeCache.set(key,rim);}const hit=rim?.at(st.azimuth);if(!hit){unknown=true;return null;}g={...hit.geometry,anchor:hit.anchor};}
   const selected=limbKind(c?.limb||((bodies.definition?.(plan.body)?.limbs??['sun','moon'].includes(plan.body))?plan.limb:'center')),residual=g&&align.viewProjector(g.azimuth,g.angle)(st.azimuth,limb(st,selected));
   return residual?.every(Number.isFinite)?{observer,at:time,geometry:g,residual,loss:Math.hypot(...residual)}:null;
  }catch{unknown=true;return null;}
 }
 const timeStarts=range.kind==='instant'?[range.start]:[...new Set([...(timeSeeds||[]),range.start,(range.start+range.end)/2,range.end])].slice(0,10);
 const bounded=(n,a,b)=>Math.max(a,Math.min(b,n));
 async function accept(q,inDomain){
  if(!q||q.loss>.002||!inDomain(q.observer)||q.at<range.start||q.at>range.end)return;
  if(domain.allows&&!domain.allows(q.observer))return;
  if(standingAt){let standing;try{standing=await standingAt(q.observer);}catch{unknown=true;return;}if(!standing)return;if(typeof standing==='object')Object.assign(q.observer,standing);}
  Object.assign(q.observer,domain.metadataAt?.(q.observer)||{});
  if(solutions.some(s=>Math.abs(s.at-q.at)<1000&&Geo().distanceKm(s.observer.latitude,s.observer.longitude,q.observer.latitude,q.observer.longitude)<.001))return;
  solutions.push(q);
 }
 async function optimize(initial,map,bounds,steps,inDomain){
  let x=initial.slice(),q=await at(...map(x));
  for(let i=0;i<30&&q&&!exhausted&&!cancelled;i++){
   if(q.loss<.0005)break;
   const columns=[];
   for(let j=0;j<x.length;j++){
    let h=steps[j];if(x[j]+h>bounds[j][1])h=-h;const xx=x.slice();xx[j]=bounded(x[j]+h,...bounds[j]);h=xx[j]-x[j];const v=h&&await at(...map(xx));if(!v){columns.length=0;break;}columns.push(v.residual.map((n,k)=>(n-q.residual[k])/h));
   }
   if(columns.length!==x.length)break;
   let delta;
   if(x.length===1){const a=columns[0],norm=a[0]*a[0]+a[1]*a[1];if(norm<1e-18)break;delta=[-(a[0]*q.residual[0]+a[1]*q.residual[1])/norm];}
   else{const [a,b]=columns,det=a[0]*b[1]-b[0]*a[1];if(!Number.isFinite(det)||Math.abs(det)<1e-15)break;delta=[(-b[1]*q.residual[0]+b[0]*q.residual[1])/det,(a[1]*q.residual[0]-a[0]*q.residual[1])/det];}
   const scale=Math.min(1,...delta.map((v,j)=>Math.max(steps[j],(bounds[j][1]-bounds[j][0])*.25)/Math.max(1e-12,Math.abs(v))));let improved=false;
   for(let back=0;back<7;back++){
    const next=x.map((v,j)=>bounded(v+delta[j]*scale/2**back,...bounds[j])),candidate=await at(...map(next));
    if(candidate&&candidate.loss<q.loss-1e-10){x=next;q=candidate;improved=true;break;}
    if(exhausted||cancelled||solutions.length>=(deps.maxSolutions??Infinity))break;
   }
   if(!improved)break;
  }
  await accept(q,inDomain);
 }
 for(const line of domain.lines){
  if(exhausted||cancelled||solutions.length>=(deps.maxSolutions??Infinity))break;
  const parts=[],vertices=[0];let total=0;
  for(let i=1;i<line.length;i++){const [lon,lat]=line[i-1],[endLon,endLat]=line[i],g=Geo().inverse(lat,lon,endLat,endLon),length=g.km*1000;if(!(length>0))continue;parts.push({start:total,end:total+length,lat,lon,azimuth:g.azimuth});total+=length;vertices.push(total);}
  if(!(total>0))continue;
  const position=s=>{const p=parts.find(p=>s<=p.end)||parts.at(-1);return Geo().destination(p.lat,p.lon,p.azimuth,(bounded(s,0,total)-p.start)/1000);};
  let nearest={s:0,d:Infinity};for(const p of parts){const v=Geo().inverse(p.lat,p.lon,seed.latitude,seed.longitude),s=bounded(v.km*1000*Math.cos((v.azimuth-p.azimuth)*rad),0,p.end-p.start)+p.start,pos=position(s),d=Geo().distanceKm(pos.latitude,pos.longitude,seed.latitude,seed.longitude);
  if(d<nearest.d)nearest={s,d};}
  const starts=[nearest.s,...vertices,...parts.map(p=>(p.start+p.end)/2)].filter((s,i,a)=>a.indexOf(s)===i);
  if(deps.nearbyFirst)starts.sort((a,b)=>Math.abs(a-nearest.s)-Math.abs(b-nearest.s));const stations=starts.slice(0,16);
  for(const t of timeStarts){for(const s of stations){
   if(exhausted||cancelled||solutions.length>=(deps.maxSolutions??Infinity))break;
   if(range.kind==='instant')await optimize([s],x=>[position(x[0]),range.start],[[0,total]],[Math.min(1,total/100)],()=>true);
   else await optimize([s,(t-range.start)/1000],x=>[position(x[0]),range.start+x[1]*1000],[[0,total],[0,(range.end-range.start)/1000]],[Math.min(1,total/100),5],()=>true);
  }if(exhausted||cancelled||solutions.length>=(deps.maxSolutions??Infinity))break;}
 }
 if(domain.polygons.length&&!exhausted&&!cancelled){
  const inverse=Geo().inverse(target.latitude,target.longitude,seed.latitude,seed.longitude),distanceM=inverse.km*1000;
  const offsets=domain.polygons.flatMap(r=>r[0]).map(([lon,lat])=>{const g=Geo().inverse(seed.latitude,seed.longitude,lat,lon);return [g.km*1000*Math.sin(g.azimuth*rad),g.km*1000*Math.cos(g.azimuth*rad)];});
  const bounds=[0,1].map(i=>[Math.min(...offsets.map(p=>p[i])),Math.max(...offsets.map(p=>p[i]))]);
  if(range.kind==='instant'){
   const position=xy=>Geo().destination(seed.latitude,seed.longitude,Math.atan2(xy[0],xy[1])/rad,Math.hypot(...xy)/1000);
   const starts=[[0,0],bounds.map(([a,b])=>(a+b)/2),...offsets].slice(0,10);
   for(const start of starts){if(exhausted||cancelled||solutions.length>=(deps.maxSolutions??Infinity))break;await optimize(start,x=>[position(x),range.start],bounds,[1,1],domain.contains);}
  }else if(distanceM>0){
   // Preserve the old explicit-composition distance constraint while replacing
   // its geographic/time caps with the supplied surface and time range.
   const angles=domain.polygons.flatMap(r=>r[0]).map(([lon,lat])=>{const g=Geo().inverse(target.latitude,target.longitude,lat,lon);return Core().Geo.angleDiff(g.azimuth,inverse.azimuth)*rad*distanceM;}),bound=[Math.min(0,...angles),Math.max(0,...angles)];
   for(const t of timeStarts){if(exhausted||cancelled||solutions.length>=(deps.maxSolutions??Infinity))break;
   await optimize([0,(t-range.start)/1000],x=>[Geo().destination(target.latitude,target.longitude,inverse.azimuth+x[0]/distanceM/rad,distanceM/1000),range.start+x[1]*1000],[bound,[0,(range.end-range.start)/1000]],[1,5],domain.contains);
   }
  }
 }
 return {solutions,attempted:true,calls,exhausted,unknown,cancelled};
}
// Nearby part guides vary time on the actual selected surface; they never
// substitute a distant fixed-time inverse point. Ground is an explicit estimate.
async function localGuides(plan,domain,{groundM,eyeM=1.5,align,bodies,isCurrent=()=>true,yieldTask}={}){
 if(!domain||!Number.isFinite(groundM)||!plan.target?.parts?.length)return {guides:[],partial:false};
 const seed={...domain.origin,groundM,elevation:groundM,groundKnown:true,surfaceAglM:0,eyeM,surfaceGeometry:domain.geometry};
 const range={kind:'window',start:plan.at-2*3600000,end:plan.at+2*3600000},out=[];let partial=false;
 const tracks=new Map(),pause=yieldTask||(()=>Promise.resolve()),cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
 if(align.observerGuides)for(let i=0;i<=16;i++){
  if(!isCurrent())return {guides:[],partial:true,cancelled:true};if(i%4===0)await pause();if(!isCurrent())return {guides:[],partial:true,cancelled:true};const at=range.start+i*900000;
  for(const p of align.observerGuides(plan.target,plan.body,{at,groundM,eyeM})){if(!tracks.has(p.partId))tracks.set(p.partId,[]);tracks.get(p.partId).push(p);}
 }
 const localPoint=p=>Geo().distanceKm(domain.origin.latitude,domain.origin.longitude,p.latitude,p.longitude)*1000<=domain.radiusM+.01;

 const nearerPlan=(a,b)=>Math.abs(a.at-plan.at)-Math.abs(b.at-plan.at);
 for(const part of (plan.target?.parts||[]).slice(0,12)){
  if(!isCurrent())return {guides:[],partial:true,cancelled:true};if(!part.id||!Number.isFinite(part.m)||typeof part.name!=='string'||!part.name.trim())continue;
  const anchor=align.partTarget?.(plan.target,part.id)||plan.target,local={...plan,target:{...anchor,rim:null,parts:[part]},partId:part.id,matchMode:'limb',composition:null,limb:'center'};
  const track=tracks.get(part.id)||[],insideArea=p=>(domain.geometry.polygons||[]).some(r=>inside(r[0],p)&&!r.slice(1).some(h=>inside(h,p)));
  const direct=track.filter(p=>localPoint(p)&&insideArea(p)).sort(nearerPlan)[0];
  if(direct){
   const g=align.geometryFrom({...direct,elevation:groundM,eyeM},local.target,{partId:part.id,eyeM}),st=bodies.state(plan.body,direct.at,{...direct,elevation:groundM+eyeM});
   const residual=g&&align.viewProjector(g.azimuth,g.angle)(st.azimuth,st.apparentAltitude);
   if(residual?.every(Number.isFinite)&&Math.hypot(...residual)<.002){out.push({...direct,groundM,eyeM,label:part.name.replace(/（[^）]*）/g,''),approximate:true});continue;}
  }
  const hints=[];
  for(const line of domain.geometry.lines||[])for(let j=1;j<line.length;j++){
   const a=line[j-1],d=[line[j][0]-a[0],line[j][1]-a[1]];
   for(let k=1;k<track.length;k++){
    const p=track[k-1],q=track[k];if(q.at<=p.at||q.at-p.at>900001)continue;
    const b=[p.longitude,p.latitude],v=[q.longitude-b[0],q.latitude-b[1]],den=cross(d,v);if(Math.abs(den)<1e-20)continue;
    const w=[b[0]-a[0],b[1]-a[1]],u=cross(w,v)/den,t=cross(w,d)/den;if(u<0||u>1||t<0||t>1)continue;
    hints.push({line,latitude:a[1]+u*d[1],longitude:a[0]+u*d[0],at:p.at+t*(q.at-p.at)});
   }
  }
  hints.sort(nearerPlan);
  const starts=hints.filter((h,i)=>hints.findIndex(p=>p.line===h.line&&Math.abs(p.at-h.at)<60000)===i).slice(0,3);if(!starts.length)starts.push(null);
  let found=null;
  for(const hint of starts){
   const start=hint?{...seed,latitude:hint.latitude,longitude:hint.longitude,surfaceGeometry:{lines:[hint.line],polygons:[]}}:seed;
   const result=await surfaceInverse(local,start,range,hint?[hint.at]:[plan.at],{align,bodies,groundAt:()=>groundM,isCurrent,yieldTask:pause,budget:Math.floor(480/starts.length),maxSolutions:1,nearbyFirst:true,standingAt:localPoint});
   if(result.cancelled||!isCurrent())return {guides:[],partial:true,cancelled:true};
   found=result.solutions[0];if(found)break;
  }
  if(found)out.push({latitude:found.observer.latitude,longitude:found.observer.longitude,at:found.at,partId:part.id,label:part.name.replace(/（[^）]*）/g,''),groundM,eyeM,approximate:true});
  else partial=true;

 }
 return {guides:out,partial};
}
// The same ground position can be supplied by more than one mapped surface.
// Only reuse a completed sampled miss for the exact geometry and fixed air.
let sampledMissScope=null;
function sampledMisses(plan,target,align,bodies){
 const atm=globalThis.AstroNotesAtmosphere,appAlign=globalThis.AstroNotesAlign;
 if(!plan.requestKey||plan.composition||plan.strict||plan.profile==='summit-contact'||target.rim||
  !(align===appAlign||align.__memoOutlines&&Object.getPrototypeOf(align)===appAlign)||bodies!==globalThis.AstroNotesBodies||!atm?.dataKey||atm.mode?.()==='auto')return null;
 const inputs=[plan.requestKey,plan.body,plan.partId,plan.matchMode,plan.limb,align,bodies,
  align.geometryFrom,align.towerOutline,align.CITY_MODELS?.[target.id],align.TOWER_MODELS?.[target.id],atm.dataKey()];
 if(!sampledMissScope||inputs.some((value,index)=>value!==sampledMissScope.inputs[index]))sampledMissScope={inputs,misses:new Map()};
 return sampledMissScope;
}
async function opportunities(plan,point,{align,bodies,terrain,groundAt,sidewalks,standingAt,isCurrent=()=>true,yieldTask=typeof AstroNotesLibrary==='object'&&AstroNotesLibrary.pause||(()=>new Promise(r=>setTimeout(r,0))),budget=12000,_surfaceSolved=false,ridgeContext=null}={}){
 const empty=(reason,partial=false)=>({solutions:[],partial,reason}),range=timeRange(plan),target=targetInput(plan.target);
 if(!range)return empty('invalid-time-spec');
 if(!target||!align||!bodies||![point?.latitude,point?.longitude].every(Number.isFinite))return empty('invalid-target-or-observer');
 if(bodies.definition&&!bodies.definition(plan.body))return empty('unknown-body');
 if(!windowValid(plan.timeWindow)||plan.compositionInvalid||plan.composition&&!valid(plan.composition,target))return empty('invalid-composition-or-time-window');
 if(!isCurrent())return empty('cancelled',true);
 try{await bodies.ensure?.(plan.body);}catch{return empty('body-data-unavailable',true);}
 let ground;try{ground=Number.isFinite(point.groundM)?point.groundM:groundAt?await groundAt(point):await terrain?.at(point);}catch{ground=null;}
 const elevation=Number.isFinite(point.standingElevationM)?point.standingElevationM:Number.isFinite(point.surfaceElevationM)?point.surfaceElevationM:Number.isFinite(point.elevation)?point.elevation:Number.isFinite(ground)?ground+(point.surfaceAglM??point.surfaceHeightM??0):null,
 eyeM=point.eyeM??point.eyeHeightAGL??1.5;
 if(!Number.isFinite(elevation)||!Number.isFinite(eyeM)||eyeM<0)return empty('standing-height-unknown',true);
 const limit=Math.max(1,Math.floor(Number.isFinite(budget)?budget:12000));
 const cache=range.kind==='instant'?null:sampledMisses(plan,target,align,bodies);
 const exactPoint=cache&&JSON.stringify([target.id,target.latitude,target.longitude,target.groundM,target.parts,range.start,range.end,plan.timeWindow,
  point.latitude,point.longitude,elevation,eyeM,limit].map(value=>Object.is(value,-0)?'-0':value));
 const cached=cache?.misses.get(exactPoint);
 if(cached){if(!isCurrent())return empty('cancelled',true);cache.misses.delete(exactPoint);cache.misses.set(exactPoint,cached);return {...cached,solutions:[]};}
 const observer={...point,elevation,eyeM},eye={...observer,elevation:elevation+eyeM},c=plan.composition;
 const g=c?geometry(observer,target,c,align):align.geometryFrom(observer,target,{partId:plan.partId==='__whole'?null:plan.partId,eyeM});
 if(!g||![g.azimuth,g.angle,g.topM,g.distanceKm].every(Number.isFinite))return empty('target-geometry-unknown',true);
 const partTarget=align.partTarget?.(target,plan.partId==='__whole'?null:plan.partId)||target;
 const strict=!!(c||plan.strict||plan.profile==='summit-contact'||target.rim&&plan.matchMode!=='overlap'),project=align.viewProjector(g.azimuth,g.angle),anchor=g.anchor||{latitude:partTarget.latitude,longitude:partTarget.longitude,heightM:g.topM};
 const pointBody=!(bodies.definition?.(plan.body)?.limbs??['sun','moon'].includes(plan.body)),whole=!plan.partId||plan.partId==='__whole';
 const outline=pointBody||!strict&&whole?align.towerOutline?.(observer,target,{eyeM,ringsOnly:true}):null;
 const selfPolygons=outline?.known&&!outline.schematic?(outline.hitPolygons||outline.polygons||[outline.hitPoints||outline.points]).filter(Boolean).map(r=>r.map(p=>project(p[0],p[1])).filter(Boolean)).filter(r=>r.length>=3):[];
 const polygons=!strict&&whole?selfPolygons:[];
 const ridgePrepared=!c&&target.rim?(ridgeContext?ridgeContext.prepare(target,align,observer):prepareRidge(target,align,observer)):null,ridge=!c&&target.rim?ridgeGeometry(observer,target,align,ridgePrepared):null;if(!c&&target.rim&&!ridge)return empty('ridge-data-unavailable',true);
 const targetBounds=polygons.length?outlineClusters(polygons,flat(polygons)):null;
 const passage=!strict&&!pointBody&&plan.matchMode==='overlap'&&(!whole||!!ridge);
 const geometryKind=ridge?'ridge':polygons.length?'silhouette':'anchor',samples=new Map();let calls=0,exhausted=false,unknown=false,cancelled=false;
 async function evaluate(at){
  at=Math.max(range.start,Math.min(range.end,at));if(samples.has(at))return samples.get(at);
  if(!isCurrent()){cancelled=true;return null;}if(calls>=limit){exhausted=true;return null;}
  if(calls%96===0){await yieldTask();if(!isCurrent()){cancelled=true;return null;}}
  calls++;let st;try{st=directionAt(bodies,plan.body,at,eye);}catch{unknown=true;return null;}
  const policy=nearPolicy(plan,bodies,st);if(![st.azimuth,st.apparentAltitude,policy.radius,policy.tolerance].every(Number.isFinite)||policy.radius<0){unknown=true;return null;}
  const selectedRidge=ridge?.at(st.azimuth),activeGeometry=selectedRidge?.geometry||g,activeAnchor=selectedRidge?.anchor||anchor,activeProject=selectedRidge?align.viewProjector(activeGeometry.azimuth,activeGeometry.angle):project;
  const chosen=limbKind(c?.limb||(policy.disc?plan.limb:'center')),height=limb(st,chosen),xy=activeProject(st.azimuth,strict?height:st.apparentAltitude);
  if(!xy)return {at,score:Infinity,eligible:false,state:st};
  const near=polygons.length?closestPoint(xy,polygons):{point:[0,0],distance:Math.hypot(...xy)},angle=Math.atan(near.distance*rad)/rad;
  const gap=strict?Math.atan(Math.hypot(...xy)*rad)/rad:Math.max(0,angle-policy.radius),tolerance=c ? .002 : strict ? 1/60 : passage ? 0 : policy.tolerance;
  const overlaps=!strict&&angle<=policy.radius,dx=xy[0]-near.point[0],dy=xy[1]-near.point[1],below=!strict&&!overlaps&&dy<0&&Math.abs(dy)>Math.abs(dx);
  const center=pointBody&&project(st.azimuth,st.apparentAltitude),selfOccluded=!!(center&&selfPolygons.length&&closestPoint(center,selfPolygons).distance<=1e-8);
  // An elevated observer can see below their local horizontal plane. This is
  // only the ellipsoid horizon; terrain/buildings are the evaluator's job.
  const horizon=horizonAt(elevation+eyeM);
  const above=(st.upperAltitude??st.apparentAltitude+policy.radius)>=horizon;
  const row={at,score:passage?angle-policy.radius:gap-tolerance,centerDistance:angle,centerXY:xy,eligible:above&&!below&&!selfOccluded&&gap<=tolerance+1e-10,state:st,gap,tolerance,overlaps,below,above,selfOccluded,geometryKind,geometry:activeGeometry,anchor:activeAnchor};samples.set(at,row);return row;
 }
 let windows=[],riseLimited=false;
 if(plan.timeWindow?.kind&&plan.timeWindow.kind!=='none'){
  const w=plan.timeWindow,events=[],from=range.start-w.afterMin*60000,until=range.end+w.beforeMin*60000;
  const limitedBodies={state:(...args)=>{if(calls>=limit){riseLimited=true;throw Error('rise-budget');}calls++;return bodies.state(...args);}};
  try{for(let cursor=from;;cursor+=DAY){await yieldTask();if(!isCurrent())return empty('cancelled',true);const end=Math.min(until,cursor+DAY);events.push(...riseSet(plan.body,cursor,end,observer,limitedBodies));if(end===until)break;}}catch{if(!riseLimited)return empty('rise-set-unavailable',true);}
  windows=events.filter(e=>w.kind==='both'||e.kind===w.kind).map(e=>[Math.max(range.start,e.at-w.beforeMin*60000),Math.min(range.end,e.at+w.afterMin*60000)]).filter(([a,b])=>a<=b);
 }else windows=[[range.start,range.end]];
 const candidates=[];
 for(const [start,end]of windows){
  if(cancelled||exhausted)break;
  if(start===end){const e=await evaluate(start);if(e?.eligible)candidates.push({...e,interval:[start,end]});continue;}
  // Five-minute brackets plus midpoint and local minima refinement. Finite
  // bracketing is deliberately reported as partial, never an absence proof.
  const count=Math.max(1,Math.ceil((end-start)/300000)),rows=[];
  for(let i=0;i<=count;i++){const e=await evaluate(start+(end-start)*i/count);if(e)rows.push(e);if(cancelled||exhausted)break;}
  for(let i=1;i<rows.length;i++){const e=await evaluate((rows[i-1].at+rows[i].at)/2);if(e)candidates.push(e);if(cancelled||exhausted)break;}
  candidates.push(...rows);
  const ordered=[...samples.values()].filter(e=>e.at>=start&&e.at<=end).sort((a,b)=>a.at-b.at);
  for(let i=1;i<ordered.length-1;i++){
   if(cancelled||exhausted)break;const e=ordered[i];if(!Number.isFinite(e.score)||e.score>ordered[i-1].score||e.score>ordered[i+1].score||e.score===ordered[i-1].score&&e.score===ordered[i+1].score)continue;
   let lo=ordered[i-1].at,hi=ordered[i+1].at;const ratio=(Math.sqrt(5)-1)/2;
   let x=hi-ratio*(hi-lo),y=lo+ratio*(hi-lo),a=await evaluate(x),b=await evaluate(y);
   for(let n=0;n<25&&hi-lo>100;n++){if(!a||!b||cancelled||exhausted)break;if(a.score<=b.score){hi=y;y=x;b=a;x=hi-ratio*(hi-lo);a=await evaluate(x);}else{lo=x;x=y;a=b;y=lo+ratio*(hi-lo);b=await evaluate(y);}}
   if(a)candidates.push(a);if(b)candidates.push(b);
  }
  // A point body crossing a building has a blocked minimum between two useful
  // near passages. Refine both silhouette transitions instead of returning
  // only the occluded minimum and losing its visible neighbours.
  if(pointBody&&selfPolygons.length){
   const edges=[...samples.values()].filter(e=>e.at>=start&&e.at<=end).sort((a,b)=>a.at-b.at);
   for(let i=1;i<edges.length;i++){
    let a=edges[i-1],b=edges[i];if(a.selfOccluded===b.selfOccluded)continue;
    for(let n=0;n<25&&b.at-a.at>100&&!cancelled&&!exhausted;n++){const mid=await evaluate((a.at+b.at)/2);if(!mid)break;candidates.push(mid);if(mid.selfOccluded===a.selfOccluded)a=mid;else b=mid;}
   }
  }
 }
 if(cancelled)return empty('cancelled',true);
 const eligible=candidates.filter(e=>e.eligible).sort((a,b)=>a.at-b.at),clusters=[];
 const ineligibleTimes=[];
 if(eligible.length>1){
  for(const sample of samples.values())if(!sample.eligible)ineligibleTimes.push(sample.at);
  ineligibleTimes.sort((a,b)=>a-b);
 }
 let nextIneligible=0;
 for(const row of eligible){
  let group=clusters.at(-1);
  const previous=group?.at(-1);
  if(previous)while(ineligibleTimes[nextIneligible]<=previous.at)nextIneligible++;
  if(!previous||row.at-previous.at>300000||ineligibleTimes[nextIneligible]<row.at){
   group=[];clusters.push(group);
  }
  group.push(row);
 }
 const solutions=[];
 for(const cluster of clusters){
  const best=cluster.reduce((a,b)=>b.gap<a.gap||passage&&b.gap===a.gap&&b.centerDistance<a.centerDistance?b:a),interval=[cluster[0].at,cluster.at(-1).at];let sunAltitude=null,side=null;
  // Return an event only after the full provider agrees at this exact time.
  // A late atmosphere/provider change must not turn an old trial into a hit.
  if(typeof bodies.direction==='function'){
   let full;try{full=bodies.state(plan.body,best.at,eye);}catch{unknown=true;continue;}
   const fields=['azimuth','geometricAltitude','apparentAltitude','angularRadius','upperAltitude','lowerAltitude','upperLimbAltitude','lowerLimbAltitude'];
   if(fields.some(key=>!Object.is(full?.[key],best.state[key]))){unknown=true;continue;}
   best.state=full;
  }
  try{sunAltitude=bodies.state('sun',best.at,eye).apparentAltitude;side=bodies.state(plan.body,best.at+1000,eye).apparentAltitude<best.state.apparentAltitude?'set':'rise';}catch{unknown=true;}
  const contactLimb=limbKind(c?.limb||plan.limb),event={at:range.kind==='instant'?range.start:best.at,intersects:strict||best.overlaps,nearTarget:!strict,
  relation:strict?(contactLimb!=='center'?'edge-contact':'anchor-hit'):best.overlaps?(geometryKind==='silhouette'?'silhouette-overlap':'anchor-hit'):'near',matchMode:strict?'limb':passage?'overlap':'near',partId:plan.partId||'tip',contactLimb,gapAngleDeg:best.gap,gapAngleRad:best.gap*rad,
  toleranceAngleDeg:best.tolerance,toleranceAngleRad:best.tolerance*rad,radius:best.state.angularRadius,altitude:best.state.apparentAltitude,azimuth:best.state.azimuth,
  targetAzimuth:g.azimuth,targetAltitude:g.angle,...(targetBounds?{targetPosition:{
    x:(best.centerXY[0]-targetBounds.minX)/(targetBounds.maxX-targetBounds.minX),y:(best.centerXY[1]-targetBounds.minY)/(targetBounds.maxY-targetBounds.minY)}}:{}),sunAltitude,side,targetGeometryKind:geometryKind,timeInterval:interval,timeIntervalSampled:true,visibility:'unknown',...(c?{
  composition:{...c},compositionResidualDeg:best.gap}:{})};
  solutions.push({observer:{...observer},event,geometry:{...best.geometry},anchor:{...best.anchor}});
 }
 let surfaceAttempted=false;
 if(strict&&!_surfaceSolved&&calls>=limit&&(point.surfaceGeometry?.polygons?.length||point.surfaceGeometry?.lines?.length||!point.surfaceGeometry&&sidewalks?.features?.length))exhausted=true;
 if(strict&&!_surfaceSolved&&!exhausted&&calls<limit){
  const starts=[];for(const s of [...samples.values()].sort((a,b)=>a.score-b.score))if(starts.every(t=>Math.abs(t-s.at)>1800000)){starts.push(s.at);if(starts.length>=6)break;}
  const inverse=await surfaceInverse({...plan,target},observer,range,starts,{align,bodies,terrain,groundAt,sidewalks,standingAt,isCurrent,yieldTask,ridgePrepared,budget:Math.min(2500,limit-calls)});
  calls+=inverse.calls;exhausted||=inverse.exhausted;unknown||=inverse.unknown;surfaceAttempted=inverse.attempted;
  if(inverse.cancelled)return empty('cancelled',true);
  for(const q of inverse.solutions){
   if(calls>=limit){exhausted=true;break;}
   const checked=await opportunities({...plan,timeSpec:{kind:'instant',at:range.kind==='instant'?range.start:q.at}},q.observer,{align,bodies,terrain,groundAt,isCurrent,yieldTask,budget:Math.max(1,limit-calls),_surfaceSolved:true,ridgeContext});calls+=checked.evaluated||0;
   if(checked.reason==='cancelled')return empty('cancelled',true);
   exhausted||=checked.reason==='budget-exhausted';unknown||=checked.partial&&checked.reason==='some-calculations-unknown';
   for(const s of checked.solutions)if(!solutions.some(p=>Math.abs(p.event.at-s.event.at)<1000&&Geo().distanceKm(p.observer.latitude,p.observer.longitude,s.observer.latitude,s.observer.longitude)<.001))solutions.push({...s,event:{...s.event,inverseSurfaceSolved:true,alignmentResidualDeg:q.loss,
   ...(c?{compositionResidualDeg:q.loss}:{})}});
  }
 }
 const partial=range.kind!=='instant'||exhausted||riseLimited||unknown||surfaceAttempted;
 const result={solutions,partial,reason:exhausted||riseLimited?'budget-exhausted':unknown?'some-calculations-unknown':solutions.length?'geometric-opportunities':partial?'no-opportunity-found-in-sampled-range':'no-opportunity-at-fixed-time',evaluated:calls};
 if(cache&&result.reason==='no-opportunity-found-in-sampled-range'&&isCurrent()&&cache===sampledMissScope&&cache===sampledMisses(plan,target,align,bodies)){
  const {partial,reason,evaluated}=result;cache.misses.set(exactPoint,{partial,reason,evaluated});
  while(cache.misses.size>2048)cache.misses.delete(cache.misses.keys().next().value);
 }
 return result;
}
// inverseSeeds: places solved at neighbouring times stay within SEED_GAP_M (the search reads about 1.75 km around a seed)
// while either is nearer than SEED_FAR_M (the reach of a target's visibility map); ten minutes the body rises or sets in
// are followed to a tenth of a second; a span is halved SEED_DEPTH times at most and a day holds SEED_MOST_TIMES times at most.
// Measured 2026-11-14 and set aside for its waiting time; taken up 2026-12-27 (user: a large low Moon on the tower from 26 km
// away is what is wanted), as ten-minute seeds skipped 鷺沼北公園 altogether.
// SEED_BUDGET: a day the Moon both rises and sets in gave 2,500 seeds before its evening was reached (2026-11-14).
const SEED_GAP_M=1500,SEED_FAR_M=50000,SEED_DEPTH=13,SEED_MOST_TIMES=2000,SEED_BUDGET=24000;
async function inverseSeeds(plan,{bodies,isCurrent=()=>true,yieldTask=typeof AstroNotesLibrary==='object'&&AstroNotesLibrary.pause||(()=>new Promise(r=>setTimeout(r,0))),groundHypothesesM,budget=SEED_BUDGET}={}){
 const target=targetInput(plan.target),range=timeRange(plan),none=reason=>({seeds:[],partial:true,reason});
 if(!target||!range||!bodies)return none('invalid-target-or-time-spec');
 if(bodies.definition&&!bodies.definition(plan.body))return none('unknown-body');
 const part=target.parts.find(p=>p.id===plan.partId)||target.parts.find(p=>p.id==='tip')||target.parts.find(p=>Number.isFinite(p.m)),top=plan.composition?.heightM??part?.m;
 if(!Number.isFinite(top))return none('target-height-unknown');
 try{await bodies.ensure?.(plan.body);}catch{return none('body-data-unavailable');}
 const ground=Number.isFinite(target.groundM)?target.groundM:0,heights=Array.isArray(groundHypothesesM)?groundHypothesesM:[0,ground,ground-100,ground+100,ground-500,ground+500],hypotheses=[...new Set(heights.filter(Number.isFinite))],seeds=[],seen=new Set();
 const count=range.kind==='instant'?0:Math.max(1,Math.ceil((range.end-range.start)/600000)),maxSeeds=Math.max(1,Math.floor(Number.isFinite(budget)?budget:SEED_BUDGET));let exhausted=false,unknown=false;
 // The times to solve at: every ten minutes, and between two of them as many more as keep the solved places within
 // SEED_GAP_M of each other out to SEED_FAR_M (in time order within each ten minutes). A low body sweeps its line tens of km in ten minutes, and the search reads
 // only a few tiles around each seed: measured 2026-11-14 (sun on 東京スカイツリー, 11/20), the tiles held 100% of the
 // line's minutes to 10 km, 95% at 10-20 km and 53% at 20-50 km.
 const grid=[];for(let i=0;i<=count;i++)grid.push(count?range.start+(range.end-range.start)*i/count:range.start);
 const strict=!!(plan.composition||plan.strict||plan.profile==='summit-contact'||target.rim),anglePad=policy=>strict?.25:Math.max(.25,policy.tolerance);
 // One place per ground height and angle, as the seeds below: near moonset a hill still has a place when the plain has none.
 const placeAt=at=>{let st,policy;try{st=bodies.state(plan.body,at,{latitude:target.latitude,longitude:target.longitude,elevation:top});policy=nearPolicy(plan,bodies,st);}catch{return null;}
  const edge=limb(st,limbKind(plan.composition?.limb||(policy.disc?plan.limb:'center'))),pad=anglePad(policy);if(![st.azimuth,edge,pad].every(Number.isFinite))return null;
  const rt=R+top;
  return {azimuth:st.azimuth,d:[edge,edge-pad,edge+pad].flatMap(angle=>hypotheses.map(h=>{
   const sine=Math.sin(angle*rad),cosine=Math.cos(angle*rad),ro=R+h+1.5,disc=ro*ro-rt*rt*cosine*cosine;if(disc<0)return Infinity;
   const length=rt*sine-Math.sqrt(disc)>0?rt*sine-Math.sqrt(disc):rt*sine+Math.sqrt(disc);if(!(length>0))return Infinity;
   const d=R*Math.atan2(length*cosine,rt-length*sine);return d>0&&d<Math.PI*R?d:Infinity;}))};};
 const times=[],apart=(a,b,i)=>Math.hypot(a.d[i]-b.d[i],Math.min(a.d[i],b.d[i])*Math.abs(AstroNotes.Geo.angleDiff(a.azimuth,b.azimuth))*rad);
 // Halve a span until its two places are close enough, or (where the body rises or sets inside it) it is a tenth of a second long (the place runs fastest just before the line leaves the ground).
 let solved=0;
 const wide=(a,b,ms)=>!!a&&!!b&&a.d.some((p,i)=>{const q=b.d[i];return Math.min(p,q)<SEED_FAR_M&&(Math.max(p,q)===Infinity?ms>100:apart(a,b,i)>SEED_GAP_M);});
 const fill=async(t0,a,t1,b,depth)=>{
  if(depth>=SEED_DEPTH||times.length>=SEED_MOST_TIMES||!wide(a,b,t1-t0))return;
  if(++solved%50===0)await yieldTask();if(!isCurrent())return;
  const tm=(t0+t1)/2,m=placeAt(tm);await fill(t0,a,tm,m,depth+1);times.push(tm);await fill(tm,m,t1,b,depth+1);
 };
 for(let i=0,here=null;i<grid.length;i++){
  if(!isCurrent())return none('cancelled');
  here??=grid.length>1?placeAt(grid[i]):null;times.push(grid[i]);
  if(i+1<grid.length){const next=placeAt(grid[i+1]);await fill(grid[i],here,grid[i+1],next,0);here=next;}
 }
 for(let i=0;i<times.length;i++){
  if(i>=maxSeeds){exhausted=true;break;}
  if(!isCurrent())return none('cancelled');if(i%12===0){await yieldTask();if(!isCurrent())return none('cancelled');}
  const at=times[i];let state;try{state=bodies.state(plan.body,at,{latitude:target.latitude,longitude:target.longitude,elevation:top});}catch{unknown=true;continue;}
  const policy=nearPolicy(plan,bodies,state);if(![state.azimuth,state.apparentAltitude,policy.radius,policy.tolerance].every(Number.isFinite)){unknown=true;continue;}
  const chosen=limbKind(plan.composition?.limb||(policy.disc?plan.limb:'center')),bodyHeight=limb(state,chosen);
  // Intersect the reverse celestial ray from the target with several possible
  // observer-height spheres. The altitude here belongs to the TARGET's local
  // frame; using it directly as the observer's altitude breaks distant seeds.
  // These spheres and angular offsets describe acquisition hypotheses only.
  const padding=anglePad(policy),angles=[bodyHeight,bodyHeight-padding,bodyHeight+padding];
  for(const h of hypotheses)for(const angle of angles){
   if(!(angle>-90&&angle<90))continue;const rt=R+top,ro=R+h+1.5,sine=Math.sin(angle*rad),cosine=Math.cos(angle*rad),disc=ro*ro-rt*rt*cosine*cosine;if(!(rt>0&&ro>0)||disc<0)continue;
   for(const length of [rt*sine-Math.sqrt(disc),rt*sine+Math.sqrt(disc)]){
    if(!(length>0))continue;
    // The far sphere intersection can lie behind the solid Earth. Omit that
    // coarse branch instead of spending the acquisition budget on its tiles.
    if(length>rt*sine&&rt*sine>0&&rt*Math.abs(cosine)<R+Math.min(0,h,ground))continue;
    const theta=Math.atan2(length*cosine,rt-length*sine),distanceM=R*theta;
    if(!(distanceM>0&&distanceM<Math.PI*R))continue;
    if(seeds.length>=maxSeeds){exhausted=true;break;}
    const bearing=(state.azimuth+180)%360,p=Geo().destination(target.latitude,target.longitude,bearing,distanceM/1000),key=[p.latitude.toFixed(5),p.longitude.toFixed(5),Math.round(at/60000)].join('/');if(seen.has(key))continue;seen.add(key);
    const radiusM=Math.max(250,distanceM*Math.tan((padding+.25)*rad));seeds.push({...p,at,distanceM,azimuth:bearing,bodyAltitude:bodyHeight,assumedGroundM:h,radiusM,approximate:true,source:'inverse-geometry-seed',priority:Math.abs(angle-bodyHeight)+Math.abs(h-ground)/10000});
   }
   if(exhausted)break;
  }
  if(exhausted)break;
 }
 seeds.sort((a,b)=>a.priority-b.priority||a.at-b.at||a.distanceM-b.distanceM);
 return {seeds,partial:true,reason:exhausted?'seed-budget-exhausted':unknown?'some-ephemeris-unknown':'approximate-terrain-hypotheses'};
}
return {valid,windowValid,limb,anchorAt,geometry,roadAt,riseSet,inWindow,windowEvents,screenAnchor,make,timeRange,opportunities,localGuides,inverseSeeds,closestPoint,definiteAngularMiss,definitePathMiss,createRidgeContext,surfaceDomainKey};
});
