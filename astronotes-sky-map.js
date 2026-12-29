/* Fixed-observer celestial map. Direction rings are angular diagrams, not ground distances. */
(function(g){
'use strict';
const DAY=86400000, cache=new Map(),passCache=new WeakMap();
const Core=g.AstroNotes||(typeof require!=='undefined'?require('./astronotes-core.js'):null);
const dayStart=Core.Jst.dayStart;
function context(body,day,o,air=''){return JSON.stringify([body,day,o.latitude,o.longitude,o.elevation??0,air]);}
function daily(body,day,o,provider,air=''){
 const key=context(body,day,o,air);if(cache.has(key))return cache.get(key);
 const points=[],events=[];const height=s=>s.altitude;
 const value=at=>height(provider(body,at,o));
 for(let at=day;at<=day+DAY;at+=120000){const s=provider(body,at,o);points.push({at,azimuth:s.azimuth,altitude:s.altitude,upperAltitude:height(s)});}
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i];if(!((a.upperAltitude<0&&b.upperAltitude>=0)||(a.upperAltitude>=0&&b.upperAltitude<0)))continue;
  let lo=a.at,hi=b.at;const rising=b.upperAltitude>a.upperAltitude;
  while(hi-lo>100){const mid=(lo+hi)/2;if((value(mid)>=0)===rising)hi=mid;else lo=mid;}
  const at=(lo+hi)/2;if(at>=day+DAY)continue;
  events.push({at,side:rising?'rise':'set',azimuth:provider(body,at,o).azimuth});
 }
 const result={points,events};cache.set(key,result);if(cache.size>12)cache.delete(cache.keys().next().value);return result;
}
const delta=Core.Geo.angleDiff;
// Reuse the day's trajectory and refine only intervals crossing the target bearing.
function passages(data,bearing,body,o,provider){
 if(!data||!Number.isFinite(bearing))return [];
 bearing=((bearing%360)+360)%360;let saved=passCache.get(data);if(!saved){saved=new Map();passCache.set(data,saved);}if(saved.has(bearing))return saved.get(bearing);
 const out=[],points=data.points,finish=points.at(-1)?.at;
 const add=at=>{if(at>=finish||out.some(p=>Math.abs(p.at-at)<500))return;const v=provider(body,at,o);if(!Number.isFinite(v.altitude)||v.altitude<0||Math.abs(delta(v.azimuth,bearing))>.001)return;out.push({at,altitude:v.altitude,azimuth:v.azimuth});};
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],da=delta(a.azimuth,bearing),db=delta(b.azimuth,bearing);
  if(!Number.isFinite(da)||!Number.isFinite(db))continue;
  if(Math.abs(da)<1e-10)add(a.at);
  if(da*db>=0||Math.abs(db-da)>=180)continue;
  let lo=a.at,hi=b.at,best=Math.abs(da)<Math.abs(db)?a.at:b.at,error=Math.min(Math.abs(da),Math.abs(db));
  for(let n=0;n<50;n++){const mid=lo+(hi-lo)/2;if(mid===lo||mid===hi)break;const d=delta(provider(body,mid,o).azimuth,bearing);if(Math.abs(d)<error){best=mid;error=Math.abs(d);}if(error<1e-7)break;if((d>=0)===(da>=0))lo=mid;else hi=mid;}
  add(best);
 }
 out.sort((a,b)=>a.at-b.at);saved.set(bearing,out);if(saved.size>16)saved.delete(saved.keys().next().value);return out;
}
// 重なる範囲の帯（run.raw = 1分ごとの {at, bearing, d 届く距離km, w 半幅°, hw 対象の横幅の半分km}）。
// 対象から distanceKm・bearing の点が帯の中なら、天体が真ん中にいちばん近い時刻を返す。外なら null。
// 帯は隣り合う分をつないで塗るので、分の間も同じようにつないで調べる（分ごとだけだと、塗った所に選べない隙間が残る）。
function bandMoment(runs,distanceKm,bearing,{reach=1,slack=0,allowed=()=>true}={}){
 let best=null,nearest=Infinity;
 const between=(a,b,f)=>({at:a.at+(b.at-a.at)*f,bearing:a.bearing+delta(b.bearing,a.bearing)*f,d:a.d+(b.d-a.d)*f,w:a.w+(b.w-a.w)*f,hw:a.hw+(b.hw-a.hw)*f});
 const closest=(a,b)=>{const step=delta(b.bearing,a.bearing);return between(a,b,step?Math.max(0,Math.min(1,delta(bearing,a.bearing)/step)):0);};
 for(const {raw} of runs)for(let i=0;i<raw.length;i++)for(const x of i?[raw[i],closest(raw[i-1],raw[i])]:[raw[i]]){
  const off=Math.abs(delta(bearing,x.bearing));
  if(distanceKm>x.d*reach||off>=nearest||off>x.w+Math.atan(x.hw/Math.max(distanceKm,.05))*180/Math.PI+slack||!allowed(x.at))continue;
  best=x.at;nearest=off;
 }
 return best;
}
// 探索用の帯は広めに保ち、表示だけを各地点・時刻の薄明境界で切る。
// 1分の隣接扇形を小さな面に分けるので、対象が昼でも遠方の夜部分は残せる。
function bandShape(target,raw,L,R,eyeM,inside){
 const vertex=(p,at)=>({latitude:p.latitude,longitude:p.longitude,at,elevation:eyeM});
 const centers=raw.map(x=>vertex(target,x.at)),left=L.map((p,i)=>vertex(p,raw[i].at)),right=R.map((p,i)=>vertex(p,raw[i].at));
 const states=new Map(),allowed=p=>{if(!states.has(p))states.set(p,inside(p));return states.get(p);};
 const crossing=(a,b)=>{
 let yes=allowed(a)?a:b,no=allowed(a)?b:a;
 for(let k=0;k<20;k++){
 const longitude=yes.longitude+delta(no.longitude,yes.longitude)/2,mid={latitude:(yes.latitude+no.latitude)/2,longitude:delta(longitude,0),at:(yes.at+no.at)/2,elevation:eyeM};
 if(inside(mid))yes=mid;else no=mid;}
 return yes;};
 const clip=points=>{const out=[];for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],aa=allowed(a),bb=allowed(b);if(aa)out.push(a);if(aa!==bb)out.push(crossing(a,b));}return out.length>=3?out:[];};
 const polygons=[],outlines=[];
 for(let i=1;i<raw.length;i++)for(const points of [[centers[i-1],left[i-1],left[i],centers[i]],[centers[i-1],right[i-1],right[i],centers[i]],[left[i-1],left[i],right[i],right[i-1]]]){const p=clip(points);if(p.length)polygons.push(p);}
 const edge=[...left,...right.slice().reverse()];for(let i=0;i<edge.length;i++){const a=edge[i],b=edge[(i+1)%edge.length],aa=allowed(a),bb=allowed(b);if(aa||bb)outlines.push([aa?a:crossing(a,b),bb?b:crossing(a,b)]);}
 return {polygons,outlines};
}
const api={dayStart,context,daily,delta,passages,bandMoment,bandShape};g.AstroNotesSkyMap=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotesSkyMap!=='undefined')globalThis.SoramiSkyMap=AstroNotesSkyMap;
