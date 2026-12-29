/* 場所カード: 対象が見える立ち位置と、そこから対象のまわりで「何度から上なら空が見えるか」を、前もって1回だけ調べたもの
 * （data/candidate-places/、tools/build-candidate-places.cjs が作る）。日付によらないので、どの日でも天体の通り道を重ねるだけで答えが出る。
 * 2026-12-28 ユーザー「基本同じ場所で撮れるのは一年に2回だよね? なんかアルゴリズムでいい感じに導き出せないの?」。
 * 輪郭すれすれは推定の誤りが多いので候補にしない。確かな候補が無く、すれすれか不明の場所だけがある日は、カードを作る時にその場所を
 * 今までの検索と同じ判定で確かめておき（settled、これから数年分）、その結果で答える。確かめていない日は、答えずに今までの検索へ回す。
 * ここは計算だけ。通信・画面・保存に触れない。 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AstroNotesPlaceCards=api;})(globalThis,function(){
'use strict';
const {Geo}=globalThis.AstroNotes||(()=>{throw Error('astronotes-core.js must load first');})(),{angleDiff}=Geo;
const FORMAT=2,D=Math.PI/180,R=6371008.8,DAY=86400000,MINUTE=60000;
// 輪郭は度の1000倍の整数。BLOCKED はその方位で空が見えない、null は調べきれなかった方位。
const BLOCKED=99000,MARGIN_DEG=.05,FLOOR=-590;
// 似た形は 0.015° まで使い回すので、輪郭からこれより近い点は、外へ出ているとも隠れているとも確かには言わない。
const SHAPE_DEG=.025;
// 円の中の見る点（generic-evaluator.js visibility と同じ9点）。
const SAMPLES=[[0,.9],[0,0],[0,-.9],[.9,0],[-.9,0],[.6364,.6364],[-.6364,.6364],[.6364,-.6364],[-.6364,-.6364]];
const angleOf=tangent=>Math.atan(tangent*D)/D;
// 対象の形は、基準点から下への長さ(m、上にはみ出す分は負)と左右の幅(m)の表。距離で割ると見かけの形（投影の度）になる。向きで変わるので、場所ごとに合う形の番号を持つ。
function shape(profile,distanceM){
 const deg=m=>m/distanceM/D;
 return profile.map(([from,to,left,right])=>({bottom:-deg(to),top:-deg(from),left:deg(left),right:deg(right)}));
}
function nearest(rows,x,y){
 let best=Infinity,point=null;
 for(const r of rows){const px=Math.max(r.left,Math.min(r.right,x)),py=Math.max(r.bottom,Math.min(r.top,y)),d=(px-x)**2+(py-y)**2;if(d<best){best=d;point=[px,py];}}
 return {distance:Math.sqrt(best),point};
}
function open(place,profile,align){
 const project=align.viewProjector(place.azimuth,place.angle),rows=shape(profile,place.distanceM);
 const bounds={minX:Math.min(...rows.map(r=>r.left)),maxX:Math.max(...rows.map(r=>r.right)),minY:Math.min(...rows.map(r=>r.bottom)),maxY:Math.max(...rows.map(r=>r.top))};
 const {latitude,longitude,elevation,eyeM}=place.row.assumedObserver,eyeElevation=elevation+eyeM;
 return {place,project,rows,bounds,eye:{latitude,longitude,elevation:eyeElevation},horizon:eyeElevation>0?-Math.acos(R/(R+eyeElevation))/D:0};
}
// その日の天体の通り道。場所の差（50kmで1°未満）は後で正確に直すので、対象の位置で1回だけ粗く求める。
const TRACK_STEP=20*MINUTE,TRACK_SLACK=60*MINUTE;
function track(bodies,body,target,start){
 const eye={latitude:target.latitude,longitude:target.longitude,elevation:30},points=[];
 for(let at=start-TRACK_SLACK;at<=start+DAY+TRACK_SLACK;at+=TRACK_STEP){const s=(bodies.direction||bodies.state)(body,at,eye);points.push({at,azimuth:s.azimuth,altitude:s.apparentAltitude});}
 return points;
}
function crossings(points,azimuth,angle){
 const out=[];
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],from=angleDiff(a.azimuth,azimuth),to=angleDiff(b.azimuth,azimuth);
  if(Math.abs(to-from)>90||from===to||from>0===to>0&&from!==0)continue;
  const share=from/(from-to),altitude=a.altitude+(b.altitude-a.altitude)*share;
  // 重なる高さから遠い日は、場所ごとの計算をせずに外す。
  if(altitude<-3||altitude>angle+4)continue;
  out.push(a.at+(b.at-a.at)*share);
 }
 return out;
}
function sample(card,bodies,body,at){
 const state=(bodies.direction||bodies.state)(body,at,card.eye),xy=card.project(state.azimuth,state.apparentAltitude);
 if(!xy)return null;
 const {distance,point}=nearest(card.rows,...xy),angle=angleOf(distance),radius=state.angularRadius,gap=Math.max(0,angle-radius);
 const low=xy[1]<point[1],lean=Math.abs(xy[1]-point[1])-Math.abs(xy[0]-point[0]),below=low&&angle>radius&&lean>0;
 // 形の誤差を入れても対象の下を通るだけ。
 // 形が少し動くと一番近くなりうる部分が、どれも真上にある時だけ。
 const under=low&&angle>radius+SHAPE_DEG&&(gap>2*radius+SHAPE_DEG||card.rows.every(r=>{
  const dx=Math.max(r.left-xy[0],0,xy[0]-r.right),dy=Math.max(r.bottom-xy[1],xy[1]-r.top,0);
  return Math.hypot(dx,dy)>distance+2*SHAPE_DEG||xy[1]<r.bottom&&dy-dx>2*SHAPE_DEG;}));
 const above=(state.upperAltitude??state.apparentAltitude+radius)>=card.horizon;
 // 許容は composition.js nearPolicy と同じ、見かけの半径の2倍。
 return {at,state,xy,angle,gap,tolerance:2*radius,eligible:above&&!below&&gap<=2*radius+1e-10,
  // 形の誤差で、許容の内側に入る（下を通るだけではなくなる）かもしれない時刻。
  maybe:above&&!under&&gap<=2*radius+SHAPE_DEG,far:!above||gap>(below?1:2),cost:gap+(under?10:below?1:0)+(above?0:20)};
}
const atEdge=(card,x,y)=>[[SHAPE_DEG,0],[-SHAPE_DEG,0],[0,SHAPE_DEG],[0,-SHAPE_DEG]].some(([dx,dy])=>nearest(card.rows,x+dx,y+dy).distance>=1e-9);
// 0 見えない、1 輪郭すれすれか不明、2 確か。確かと言うのは、違う方位の2点以上が空へ出ている時だけ。
// 遠くの建物の角は幅1m（11km先で0.005°）でも測る刻みをすり抜けるので、1点だけを頼りにすると外れる（稲毛海浜公園・柴又公園、2026-12-29）。
function sees(card,{state},align){
 const {sky,step}=card.place,half=(sky.length-1)/2,radius=state.angularRadius,unproject=align.viewUnprojector(state.azimuth,state.apparentAltitude);
 const up=(state.upperAltitude??state.apparentAltitude+radius)-state.apparentAltitude,down=state.apparentAltitude-(state.lowerAltitude??state.apparentAltitude-radius),tan=v=>Math.tan(v*D)/D;
 let best=0,open=null;
 for(const [x,y] of SAMPLES){
  const [azimuth,altitude]=unproject(x*tan(radius),y*tan(y>=0?up:down)),seen=card.project(azimuth,altitude);
  if(!seen)continue;
  const off=nearest(card.rows,...seen).distance;
  // 形の中。縁のすぐ内側なら、本当は外かもしれないので、空が見える高さなら不明に数える。
  if(off<1e-9&&!atEdge(card,...seen))continue;
  const at=angleDiff(azimuth,card.place.azimuth)/step+half,i=Math.floor(at);
  // 測った範囲の外と、測った下限より下は、見えないとも見えるとも言わない。
  if(i<0||i>=sky.length-1){best=Math.max(best,1);continue;}
  const pair=[sky[i],sky[i+1]],around=[...pair,sky[i-1]??BLOCKED,sky[i+2]??BLOCKED];
  if(pair.includes(null)){best=Math.max(best,1);continue;}
  // 建物の間の細い隙間は刻みの間で読み違えるので、両隣の方位も含めた一番高い輪郭より上だけを確かとする。
  if(off>SHAPE_DEG&&!around.includes(null)&&altitude>Math.max(...around)/1000+MARGIN_DEG){if(open!==null&&open!==x)return 2;open=x;best=1;continue;}
  if(altitude>Math.min(...pair)/1000-MARGIN_DEG||Math.min(...pair)<=FLOOR)best=1;
 }
 return best;
}
const REFINE=[60,30,15,7.5,3,1].map(s=>s*1000),SPAN_STEP=30000,SPAN_COUNT=30;
// 1つの場所で、その日に重なって見える時刻。{at,interval,certain}。重なっても隠れる時は hidden に数える。
function passes(card,{bodies,align,body,start,points}){
 const out=Object.assign([],{hidden:0}),end=start+DAY-1,cache=new Map(),inDay=at=>Math.max(start,Math.min(end,at));
 const look=at=>{at=inDay(at);if(!cache.has(at))cache.set(at,sample(card,bodies,body,at));return cache.get(at);};
 for(const rough of crossings(points,card.place.azimuth,card.place.angle)){
  let best=null;const take=q=>{if(q&&(!best||q.cost<best.cost-1e-12||Math.abs(q.cost-best.cost)<=1e-12&&q.angle<best.angle))best=q;};
  for(let i=-10;i<=10;i++)take(look(rough+i*2*MINUTE));
  if(!best||best.far)continue;
  for(const width of REFINE){const at=best.at;take(look(at-width));take(look(at+width));}
  // 調べた時刻のうち、形の誤差しだいで重なり、空も見えるかもしれないもの。
  const doubt=()=>{for(const q of cache.values())if(q?.maybe&&!q.eligible&&Math.abs(q.at-rough)<=TRACK_SLACK&&sees(card,q,align)){out.push({at:q.at,sample:q,times:[q],interval:[q.at,q.at],certain:false});return true;}return false;};
  if(!best.eligible){doubt();continue;}
  // 重なっている間のどこかで見えればよい。最も重なる時刻から外へ順に見る。
  const alive=[true,true],times=[best];
  for(let i=1;i<=SPAN_COUNT&&(alive[0]||alive[1]);i++)for(const [k,sign] of [[0,-1],[1,1]]){if(!alive[k])continue;const at=best.at+sign*i*SPAN_STEP,q=at<start||at>end?null:look(at);if(q?.eligible)times.push(q);else alive[k]=false;}
  let chosen=null,grade=0;for(const q of times){const g=sees(card,q,align);if(g>grade){grade=g;chosen=q;if(g===2)break;}}
  if(!grade){if(!doubt())out.hidden++;continue;}
  if(out.some(p=>Math.abs(p.at-chosen.at)<5*MINUTE))continue;
  const all=times.map(q=>q.at);out.push({at:chosen.at,sample:chosen,times,interval:[Math.min(...all),Math.max(...all)],certain:grade===2});
 }
 return out;
}
// 検索（generic-evaluator.js accepted.push）が返すのと同じ形の候補。時刻で変わる所だけを入れ直す。
function rowOf(card,pass,{bodies,body,start,photographability}){
 const {row:base,distanceM:_m}=card.place,{state,gap,angle,xy,tolerance}=pass.sample,observer=base.assumedObserver,at=pass.at,b=card.bounds;
 const sun=bodies.state('sun',at,{...observer,...card.eye}).apparentAltitude,later=bodies.state(body,at+1000,card.eye).apparentAltitude,overlaps=angle<=state.angularRadius;
 const id=[base.surfaceId||observer.sourceId||'surface',observer.latitude.toFixed(7),observer.longitude.toFixed(7),observer.elevation.toFixed(2),Math.round(at/1000)].join(':');
 return {...base,id,place:{...base.place,id},rank:[Math.round(card.place.angle*10)/10,gap],quality:{...base.quality,photographyClass:photographability(body,state,sun)},
  event:{at,intersects:overlaps,nearTarget:true,relation:overlaps?'silhouette-overlap':'near',matchMode:'near',partId:'__whole',contactLimb:'center',gapAngleDeg:gap,gapAngleRad:gap*D,toleranceAngleDeg:tolerance,toleranceAngleRad:tolerance*D,
   radius:state.angularRadius,altitude:state.apparentAltitude,azimuth:state.azimuth,targetAzimuth:card.place.azimuth,targetAltitude:card.place.angle,
   targetPosition:{x:(xy[0]-b.minX)/(b.maxX-b.minX),y:(xy[1]-b.minY)/(b.maxY-b.minY)},sunAltitude:sun,side:later<state.apparentAltitude?'set':'rise',targetGeometryKind:'silhouette',timeInterval:pass.interval,timeIntervalSampled:true,visibility:'unknown'}};
}
// file: 配ったカード。戻り値は検索の結果と同じ形、または確かに答えられない日は null。
function create(file,{bodies,align,photographability}){
 if(file?.format!==FORMAT||!Array.isArray(file.places)||!Array.isArray(file.profiles))return null;
 const cards=file.places.map(place=>{const {surface,evidence,...observer}=place.row.assumedObserver,sourceEvidence=file.evidence[evidence];
  return open({...place,row:{...place.row,sourceEvidence,assumedObserver:{...observer,surfaceGeometry:file.surfaces[surface],sourceEvidence}}},file.profiles[place.shape],align);});
 // 前もって確かめた日。{doubtful:確かめた場所の番号, unverified:見通しを確かめられなかった数, hits:[場所の番号, 時刻, 始まり, 終わり（その日の0時からの秒）]}
 const settledOn=(body,start)=>{const s=file.settled;return s?.[body]?.[Math.round((start-s.first)/DAY)]||null;};
 // onDoubt: カードを作る道具が、確かめる場所の番号を受け取る。
 function answer({body,start,accept=()=>true,onDoubt=null}){
  const points=track(bodies,body,file.target,start),rows=[],refused={},doubts=[];let unsure=0,blocked=0,shownPlaces=0;
  for(const [n,card] of cards.entries()){
   const found=passes(card,{bodies,align,body,start,points});let doubtful=false,shown=false,reason='';
   for(const pass of found){
    // 1年通して確かな日が無かった場所（borderline）は、どの日も候補にしない。
    if(!pass.certain||card.place.borderline){doubtful=true;continue;}
    const made=q=>rowOf(card,q,{bodies,body,start,photographability});let row=made(pass),accepted=accept(row);
    // その時刻に入れない（閉館・夜間）なら、同じ重なりの中の、入れて確かに見える時刻を探す。
    if(accepted!==true)for(const q of pass.times){
     if(q===pass.sample||sees(card,q,align)!==2)continue;
     const other=made({...pass,at:q.at,sample:q});if(accept(other)===true){row=other;accepted=true;break;}
    }
    if(accepted===true){rows.push(row);shown=true;}else if(typeof accepted==='string')reason=accepted;
   }
   // 件数は場所ごとに1つ。
   if(shown)shownPlaces++;else if(doubtful)unsure=doubts.push(n);else if(reason)refused[reason]=(refused[reason]||0)+1;else if(found.hidden)blocked++;
  }
  if(!rows.length&&unsure){
   onDoubt?.(doubts);const known=settledOn(body,start);
   if(!known||doubts.some(n=>!known.doubtful.includes(n)))return null;
   const places=new Set(known.hits.map(h=>h[0]));
   for(const [n,at,from,to] of known.hits){
    const card=cards[n],time=start+at*1000,pass=sample(card,bodies,body,time);if(!pass)return null;
    const row=rowOf(card,{at:time,sample:pass,interval:[start+from*1000,start+to*1000]},{bodies,body,start,photographability});
    // その時刻に入れない施設は、ほかの時刻をここでは探さないので、今までの検索へ回す。
    if(accept(row)!==true)return null;rows.push(row);
   }
   shownPlaces=places.size;unsure=known.unverified;blocked+=known.doubtful.length-shownPlaces-unsure;
  }
  rows.sort((a,b)=>a.event.at-b.event.at);
  const others=blocked+unsure+shownPlaces+Object.values(refused).reduce((a,b)=>a+b,0);
  return {rows,preparedOn:file.preparedOn,counts:{checked:cards.length,unknown:0,blocked,noOverlap:cards.length-others,unverified:unsure,heightUnknown:0,nearBuilding:0,
    obstacle:0,outsideFrame:0,offDistance:0,mapRegions:0,mapPoints:0,sameArea:0,deferred:0,shown:shownPlaces,...refused},
   retryAt:0,limited:true,coverageStatus:'partial',jobStatus:'complete',canContinue:false,coverage:{regions:file.regions,pendingPoints:0,timeDeferredPoints:0,retryPending:0,retryPoints:0,retrySources:0,nextCursor:null,approximateInverse:true},dataVersion:'generic-v1'};
 }
 return {answer,cards};
}
return {FORMAT,BLOCKED,create,open,distanceTo:(card,[x,y])=>nearest(card.rows,x,y).distance,passes,sees,track,rowOf};
});
