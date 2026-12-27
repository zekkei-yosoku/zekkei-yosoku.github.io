/* Search job owner for the generic trial. No DOM, storage, or ambient IO. */
(function(root){
'use strict';
const api=root.AstroNotesCandidateDiscovery||(typeof require==='function'?require('./search.js'):null);
const Composition=root.AstroNotesCandidateComposition||(typeof require==='function'?require('./composition.js'):null);
const {Geo}=root.AstroNotes||(()=>{throw Error('astronotes-core.js must load first');})(),{angleDiff}=Geo;
const allowedPoint=p=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<85&&Math.abs(p.longitude)<=180;
function requestKey(p){return JSON.stringify([p.owner,p.body,p.target,p.partId,p.limb,p.matchMode,p.profile,p.strict,p.composition,!!p.compositionInvalid,p.timeWindow,p.timeSpec||{kind:'day',at:api.day(p.at)},p.atmosphere,p.lens?.mode==='unspecified'?{mode:'unspecified'}:p.lens,p.extraTargets,
p.requireAllTargets,p.includeRoads===true,...(p.overlapMembers?[p.overlapMembers]:[]),...(p.pointNight?[{pointNight:true}]:[]),
...(p.minDistanceM>0?[{minDistanceM:p.minDistanceM}]:[]),...(p.maxDistanceM>0?[{maxDistanceM:p.maxDistanceM}]:[]),...(p.seedBand?[{seedBand:p.seedBand.key,...(p.seedBand.status?{status:p.seedBand.status,body:p.seedBand.body}:{})}]:[])]);}
// 2026-11-26 trial（段階②）: 目標物が中心の地図から探す時は、逆算の種を重なる範囲（帯）の中だけにする。
// 帯は1分ごとの [目標物から見た方位（子午線の収束を直した値）, 外端までの距離km, 半幅°, 対象の横幅の半分km]。
// 対象の横幅は距離が近いほど大きく見えるので距離ごとに角度へ直し、種の半径ぶんの余裕も見る。
function inSeedBand(band,seed){
 const t=band.target,R=6371,rad=Math.PI/180,dLat=(seed.latitude-t.latitude)*rad,dLon=(seed.longitude-t.longitude)*rad,mean=(seed.latitude+t.latitude)/2*rad;
 const x=dLon*Math.cos(mean)*R,y=dLat*R,dist=Math.hypot(x,y),bearing=(Math.atan2(x,y)/rad+360)%360,pad=Math.max(.05,Math.atan2((seed.radiusM||250)/1000,Math.max(dist,.05))/rad);
 for(const [b,d,w,hw=0] of band.samples){const delta=Math.abs(angleDiff(bearing,b)),width=w+Math.atan(hw/Math.max(dist,.05))/rad;if(delta<=width+pad&&dist<=d+(seed.radiusM||250)/1000)return true;}
 return false;
}
function bandSeeds(inverse,band){
 if(!band||!Array.isArray(band.samples)||!inverse?.seeds)return inverse;
 const seeds=inverse.seeds.filter(seed=>inSeedBand(band,seed));
 return {...inverse,seeds,bandFiltered:inverse.seeds.length-seeds.length};
}
// 2026-12-27: 対象から離れた場所だけ（plan.minDistanceM）、または近い場所だけ（plan.maxDistanceM）を探す指定。指定が無ければ種も鍵も従来と同じ。
// 種は中心の位置なので、種の半径のどこかが範囲に入れば残し、確定した撮影地点は指定ちょうどで切る。
// 2026-12-27: 見通しを確かめられる距離（塔の上部は50km）より遠い地点は、調べても必ず候補にならない。11/25の月×スカイツリーでは
// 時間の約半分がそこに使われていた。地点は土手の上などへ少し動くので、その分の余裕（REACH_SLACK_M）を見て外す。
const REACH_SLACK_M=200;
function beyondReach(plan,p,limitM,slackM=0){
 return !!plan.target&&Number.isFinite(limitM)&&Geo.distanceKm(plan.target.latitude,plan.target.longitude,p.latitude,p.longitude)*1000-slackM>limitM+REACH_SLACK_M;
}
// 2026-12-27: 同じ公園の中を何十地点も最後まで計算すると、別の場所へ進むのが遅れる。同じ公園・同じ道（placeId）の、周り NEARBY_M に
// 候補が enough 地点あれば、残りは調べない。名前の違う隣の場所は減らさず、1地点は時刻がいくつあっても1つと数える。すぐ前に木がある立ち位置は半分に数え、木のない所を倍の数まで探す。対岸は別の場所。
const NEARBY_M=200;
function enoughNearby(rows,p,enough){
 if(!(enough>0)||!p.placeId||p.surveyedTargets||rows.length<enough)return false;
 const bank=p.sourceEvidence?.riverBank,counted=new Set();let found=0;
 for(const row of rows){
  const o=row.assumedObserver||row.place;
  if(!o||o.placeId!==p.placeId||o.surveyedTargets||(o.placeKind??row.placeKind)!==p.placeKind)continue;
  const spot=o.latitude+','+o.longitude;if(counted.has(spot))continue;counted.add(spot);
  const other=o.sourceEvidence?.riverBank;if(bank&&other&&bank.river===other.river&&bank.side!==other.side)continue;
  if(Geo.distanceKm(o.latitude,o.longitude,p.latitude,p.longitude)*1000<=NEARBY_M&&(found+=row.quality?.upperTower?.nearTrees?.5:1)>=enough)return true;
 }
 return false;
}
function outsideDistance(plan,p,slackM=0){
 if(!plan.target||!(plan.minDistanceM>0||plan.maxDistanceM>0))return false;
 const m=Geo.distanceKm(plan.target.latitude,plan.target.longitude,p.latitude,p.longitude)*1000;
 return plan.minDistanceM>0&&m+slackM<plan.minDistanceM||plan.maxDistanceM>0&&m-slackM>plan.maxDistanceM;
}
function distanceSeeds(inverse,plan){
 if(!(plan.minDistanceM>0||plan.maxDistanceM>0)||!inverse?.seeds)return inverse;
 return {...inverse,seeds:inverse.seeds.filter(seed=>!outsideDistance(plan,seed,seed.radiusM||500))};
}
// 確認した地点の、対象からの距離の範囲。候補が無い時に、どこまで確かめたかを画面で言うために使う。
function widenSpan(span,plan,p){
 if(!plan.target)return span;
 const m=Geo.distanceKm(plan.target.latitude,plan.target.longitude,p.latitude,p.longitude)*1000;
 return Number.isFinite(m)?{fromM:Math.min(m,span?.fromM??m),toM:Math.max(m,span?.toM??m)}:span;
}
function regionsFor(seeds){
 const map=new Map(),size=.005;
 for(const seed of seeds||[]){
  if(!allowedPoint(seed))continue;
  // Small service tiles are scheduling units. A budget never turns the unvisited tiles into 'no solution'.
  const radius=Math.max(200,seed.radiusM||500),dy=radius/111195,dx=dy/Math.max(.1,Math.cos(seed.latitude*Math.PI/180));
  const cx=Math.floor(seed.longitude/size),cy=Math.floor(seed.latitude/size);
  const nx=Math.min(3,Math.ceil(dx/size)),ny=Math.min(3,Math.ceil(dy/size));
  for(let x=cx-nx;x<=cx+nx;x++)for(let y=cy-ny;y<=cy+ny;y++){
   const bbox=[x*size,y*size,(x+1)*size,(y+1)*size];if(bbox[0]<-180||bbox[2]>180||bbox[1]<-85||bbox[3]>85)continue;
   const near=Math.hypot(((x+.5)*size-seed.longitude)*Math.cos(seed.latitude*Math.PI/180),(y+.5)*size-seed.latitude)*111195;
   // A low body is seen from far away, nearly level; a high one only from close by, looking up.
   // Recorded shots centre on 2-6 deg (median 2.9, 75% under 5.8), and the shot the user aims for (2026-12-27) is a tower
   // 26 km away at about 1.4 deg with a large moon on its tip. So 1-4 deg comes first, the steeper seeds after it, and
   // only the seeds under 1 deg, where the first house in front decides, are put back.
   const alt=Math.max(0,seed.bodyAltitude||0),preferAngle=alt<1?(1-alt)*1.5:alt<4?0:(alt-4)/2;
   const priority=(seed.priority||0)+near/radius+preferAngle,id=x+','+y;
   const previous=map.get(id);if(!previous||priority<previous.priority)map.set(id,{id,bbox,priority,source:'inverse-celestial-rays',seedAt:seed.at,seedRadiusM:radius,localEnvelopeIncomplete:dx>3*size||dy>3*size});
  }
 }
 return [...map.values()].sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id));
}
const placeKindsFor=plan=>new Set(['viewpoint','plaza','park','riverbank',...(plan.includeRoads===true?['sidewalk','road']:[])]);
const SAME_PLACE_AHEAD=4;
function createGenericSearch({provider,evaluate,bodies,prefilter=null,acceptCandidate=()=>true,maxPointsPerBatch=40,maxDeferredPoints=384,
 reachM=()=>Infinity,lookAhead=1,enoughPoints=0,inverseOptions={},now=()=>Date.now(),yieldTask=typeof AstroNotesLibrary==='object'&&AstroNotesLibrary.pause||(()=>new Promise(r=>setTimeout(r,0)))}={}){
 const sessions=new Map();
 const fresh=(key,inverse,lastResult=null)=>({key,regions:regionsFor(inverse?.seeds),span:null,inverse,lastResult,rows:[],queue:[],pointData:new Map(),pointDomains:new Map(),visitedDomains:new Set(),timeDeferred:new Set(),seen:new Set(),seenRows:new Set(),cursor:0,started:false,
 counts:{checked:0,unknown:0,blocked:0,noOverlap:0,unverified:0,heightUnknown:0,nearBuilding:0,obstacle:0,outsideFrame:0,offDistance:0,mapRegions:0,mapPoints:0,sameArea:0,
 deferred:0},coverage:[],retryWork:new Map(),busy:false});
 // Rechecking the same conditions replaces only working progress. The last
 // complete result remains available when a recheck fails or is cancelled.
 function restart(plan){const key=requestKey(plan),previous=sessions.get(key);if(previous?.busy&&previous.current?.()!==false)return false;if(previous)sessions.set(key,fresh(key,previous.inverse,previous.lastResult));return true;}
 async function search(plan,{onProgress=()=>{},onFirstResult,onRows,isCurrent=()=>true,signal,more=false,retryFailed=true,deadline=Infinity,pointLimit=maxPointsPerBatch,
  shouldPause=()=>false,providerOptions={},prioritizeKnown=false,diverse=false,deferTimedOut=()=>false,deprioritizePoints=()=>()=>false,mapBudgetMs=Infinity,retryWork=null,retainFailures=false}={}){
  if(plan.compositionInvalid)throw Error('invalid-composition');
  const key=requestKey(plan),placeKinds=placeKindsFor(plan);let session=sessions.get(key);
  const kindAllowed=(row,fallback)=>{
   const kind=row.placeKind??fallback;if(placeKinds.has(kind))return true;
   if(plan.includeRoads!==true)return false;
   const source=row.sourceEvidence,evidence=source?.categoryEvidence;
   return kind==='unknown'&&source?.kind==='surveyed-viewpoint'&&!!evidence&&['research-kind','research-description','mapped-category','official-description','unclassified'].includes(evidence.basis)
    &&typeof evidence.detail==='string'&&Array.isArray(evidence.sourceUrls)&&evidence.sourceUrls.every(url=>typeof url==='string');
  };
  const wanted=()=>!signal?.aborted&&(deadline===Infinity||now()<deadline)&&isCurrent();
  // Shared loaders may finish after this action. Stop waiting without granting
  // their late response ownership of the queue or any displayed result.
  const wait=(promise,reader=signal)=>{
   if(!reader)return promise;
   let abort;return Promise.race([promise,new Promise((_,reject)=>{abort=()=>reject(Error('candidate-cancelled'));if(reader.aborted)abort();else reader.addEventListener('abort',abort,{once:true});})])
    .finally(()=>reader.removeEventListener('abort',abort));
  };
  try{
  if(!wanted())return {cancelled:true};
  // An applicable but unfinished/empty band must never become an unrestricted search.
  if(plan.seedBand?.status&&plan.seedBand.status!=='ready')return {cancelled:true,reason:'seed-band-'+plan.seedBand.status};
  if(plan.seedBand?.body&&plan.seedBand.body!==plan.body)return {cancelled:true,reason:'seed-band-body'};
  if(plan.seedBand?.status==='ready'&&!plan.seedBand.samples.length){const empty=fresh(key,{seeds:[]});empty.started=true;empty.cursor=null;empty.lastResult=result(empty);sessions.set(key,empty);return empty.lastResult;}
  // A cancelled A job may still await shared IO when the user returns A→B→A.
  // Retire only the obsolete owner; an active same-key job still owns its queue.
  if(session?.busy&&session.current?.()===false){
   // Detach mutable progress from the obsolete owner. Completed batches and
   // the pending point/cursor survive even if its IO never acknowledges abort.
   session={...session,rows:session.rows.slice(),queue:session.queue.slice(),pointData:new Map(session.pointData),pointDomains:new Map(session.pointDomains),visitedDomains:new Set(session.visitedDomains),
    timeDeferred:new Set(session.timeDeferred),seen:new Set(session.seen),seenRows:new Set(session.seenRows),retryWork:new Map(session.retryWork),
    counts:{...session.counts},coverage:session.coverage.slice(),busy:false,current:null};sessions.set(key,session);
  }
  if(session?.busy)return {cancelled:true,reason:'busy'};
  if(!session?.inverse){
   // Claim ownership before the first await so another caller with these
   // conditions cannot start a second inverse solve.
   const preparing=session??fresh(key,null);
   preparing.busy=true;
   preparing.current=wanted;
   sessions.set(key,preparing);while(sessions.size>4)sessions.delete(sessions.keys().next().value);
   const isOwner=()=>sessions.get(key)===preparing, ownsPreparation=()=>wanted()&&isOwner();
   const stopped=()=>isOwner()?{cancelled:true}:{cancelled:true,reason:'stale-owner'};
   try{
    await wait(bodies.ensure(plan.body));if(!ownsPreparation())return stopped();
    onProgress({stage:'inverse',checked:0});
    const solve=p=>Composition.inverseSeeds(p,{bodies,isCurrent:ownsPreparation,yieldTask,...inverseOptions});
    const inverse=distanceSeeds(bandSeeds(await wait(root.AstroNotesTrialOverlap?.inverse?.(plan,solve)??solve(plan)),plan.seedBand),plan),limitM=reachM(plan.target);
    if(inverse?.seeds&&Number.isFinite(limitM))inverse.seeds=inverse.seeds.filter(seed=>!beyondReach(plan,seed,limitM,seed.radiusM||500));
    if(!ownsPreparation())return stopped();
    session=fresh(key,inverse,preparing.lastResult);
    // The page reload saved rows, but not the provider and evaluator queues.
    // Keep the confirmed rows as the new pass regenerates work at its start.
    if(more){session.rows=preparing.rows.slice();session.seenRows=new Set(preparing.seenRows);}
    sessions.set(key,session);
   }catch(error){if(!isOwner())return stopped();throw error;}
   finally{preparing.busy=false;}
  }
  if(!more&&session.started)return {...result(session),cached:true};
  session.busy=true;session.current=wanted;let pendingPoint=null,batchOpen=true;const ahead=new Map();
  try{
   const limitM=reachM(plan.target),enqueue=(points,data)=>{for(const p of points){if(!allowedPoint(p)||!kindAllowed(p)||beyondReach(plan,p,limitM))continue;
    const id=[p.surfaceId||p.sourceId,p.latitude.toFixed(7),p.longitude.toFixed(7),p.surfaceHeightM??p.groundM].join(':');if(session.seen.has(id))continue;
    session.seen.add(id);
    // 調査済みの地点は立つ位置が動かないので、計算の前に下限で外せる。
    if(p.surveyedTargets&&outsideDistance(plan,p)){session.counts.checked++;session.counts.offDistance++;session.span=widenSpan(session.span,plan,p);continue;}
    session.queue.push(p);session.pointData.set(p,data);if(diverse)session.pointDomains.set(p,Composition.surfaceDomainKey(p));}};
   const visited=p=>{const domain=session.pointDomains.get(p);return domain!=null&&session.visitedDomains.has(domain);};
   const deferred=p=>session.timeDeferred.has(p);
   const hold=(id,work)=>{
    const previous=session.retryWork.get(id),attempts=(previous?.attempts||0)+1;
    session.retryWork.set(id,{...work,id,attempts,retryAt:now()+Math.min(60000,5000*2**Math.min(4,attempts-1))});
   };
   if(retryWork?.kind==='point'){
    const index=session.queue.indexOf(retryWork.point);if(index>=0)session.queue.splice(index,1);
    session.queue.unshift(retryWork.point);session.pointData.set(retryWork.point,retryWork.data);
    if(diverse)session.pointDomains.set(retryWork.point,Composition.surfaceDomainKey(retryWork.point));
   }
   // Known fixed viewpoints need no OSM page or hundreds of ground samples.
   // They still pass the same exact geometry and visibility evaluation.
   if(prioritizeKnown&&!session.surveyedChecked&&typeof provider.surveyed==='function'){
    const known=await wait(provider.surveyed(plan));if(!wanted())return {cancelled:true};
    enqueue(known,{features:[]});session.surveyedChecked=true;
   }
   // Read the current records once per scheduling decision, not once for each
   // point inspected by find/every. Priority changes never remove queued work.
   const lowerPriority=deprioritizePoints();
   const retrySource=retryWork?.kind==='source'?retryWork:null;
   const room=()=>session.queue.length+session.retryWork.size<maxDeferredPoints;
   if(retrySource||room()&&(!session.queue.length||diverse&&session.queue.every(p=>deferred(p)||visited(p)||lowerPriority(p)))&&(session.cursor!==null||!session.started)){
    // The optional map must not hold known fixed viewpoints. Compute it once,
    // just before the first ordinary provider page, within the same deadline.
    if(prefilter&&!session.mapChecked){
     const mapOwner=new AbortController(),cancelMap=()=>mapOwner.abort(),mapDeadline=Math.min(deadline,now()+mapBudgetMs);
     signal?.addEventListener('abort',cancelMap,{once:true});
     const mapTimer=Number.isFinite(mapDeadline)?setTimeout(cancelMap,Math.max(1,mapDeadline-now())):null;
     const mapCurrent=()=>wanted()&&!mapOwner.signal.aborted&&now()<mapDeadline;
     try{const f=await wait(prefilter.regions(plan,session.regions,{isCurrent:mapCurrent,signal:mapOwner.signal,deadline:mapDeadline}),mapOwner.signal);
      if(!wanted())return {cancelled:true};
      if(f&&mapCurrent()){session.counts.mapRegions=session.regions.length-f.regions.length;session.regions=f.regions;session.mapContext=f.context||null;}}
     catch(e){if(!wanted())return {cancelled:true};if(e?.message!=='candidate-cancelled')globalThis.AstroNotesErrors?.note('candidates.visibility-map',e);}
     finally{if(mapTimer!==null)clearTimeout(mapTimer);signal?.removeEventListener('abort',cancelMap);mapOwner.abort();
      // A slow optional filter must not prevent exact evaluation on every resume.
      session.mapChecked=true;}}
    onProgress({stage:'places',...session.counts});
    const cursor=retrySource?.cursor??session.cursor??0;
    session.regionSchedule??=provider.prepareRegions?.(session.regions);
    const data=await wait(provider.load(plan,{...providerOptions,regions:session.regions,regionSchedule:session.regionSchedule,cursor,isCurrent:wanted,onProgress,signal,deadline,retryFailed,pointKinds:placeKinds}));
    if(!wanted()||data.cancelled)return {cancelled:true};
    const points=[...(data.points||[])];
    // Surveyed places of this target go in once, wherever the regions lie (place-provider.js surveyedViewpoints).
    if(!session.started&&!session.surveyedChecked&&typeof provider.surveyed==='function'){const known=await wait(provider.surveyed(plan));if(!wanted())return {cancelled:true};points.unshift(...known);session.surveyedChecked=true;}
    // Commit a provider page only after all awaited preparation is current.
    if(!wanted())return {cancelled:true};
    session.coverage.push(data.coverage||{});session.providerPartial=!!data.partial;
    if(!retrySource)session.cursor=data.coverage?.nextCursor??null;
    session.retryAt=data.coverage?.retryAfterMs>0?now()+data.coverage.retryAfterMs:0;
    if(retrySource){
     if(data.coverage?.failedRegions?.length)hold(retrySource.id,retrySource);
     else if(data.coverage?.nextCursor){session.retryWork.set(retrySource.id,{...retrySource,cursor:data.coverage.nextCursor});}
     else{session.retryWork.delete(retrySource.id);}
    }else if(retainFailures)for(const tile of data.coverage?.failedRegions||[]){
     const id='source:'+tile.id;
     if(!session.retryWork.has(id))hold(id,{kind:'source',cursor:{batchTiles:[{id:tile.id,bbox:tile.bbox,regionId:tile.regionId}],afterCursor:null}});
    }
    // Public places are the default; independent roads need an explicit opt-in.
    enqueue(points,data);
    const order=['viewpoint','plaza','park','riverbank','sidewalk'];session.queue.sort((a,b)=>order.indexOf(a.placeKind)-order.indexOf(b.placeKind));
    session.data=data;
   }
   // 待ち行列が満杯の回は、次の地点データを読まずに1回分を片付ける。1地点空くたびに読みに行くと、先に始めた計算を毎回捨てる。
   const full=!room();
   session.started=true;let count=0;
   let publishFirst=onFirstResult&&!session.rows.length;
   // 2026-12-27: 1地点ずつ通信を待つと、検索の時間の半分が待ちになる。この回で次に調べる地点を先に始めておく。
   // 結果は従来と同じ順番で1件ずつ採るので、候補・件数・区切りは変わらない。この回が終わったら先読みは止める。
   const evaluateAt=(point,data,alive)=>root.AstroNotesTrialOverlap?.evaluate?.(plan,p=>evaluate({...p,requestKey:key},point,data,{isCurrent:alive,signal,deadline}))??evaluate({...plan,requestKey:key},point,data,{isCurrent:alive,signal,deadline});
   const alive=()=>batchOpen&&wanted();
   const startAhead=point=>{
    const lower=deprioritizePoints();
    const upcoming=session.queue.filter(p=>p!==point&&!lower(p)&&!deferred(p)&&!ahead.has(p));
    // 選ぶ順（まだ見ていない面が先）を、先読みする分だけ先に当てはめる。外れても、始めた計算は後でそのまま使う。
    const domains=new Set([session.pointDomains.get(point),...[...ahead.keys()].map(p=>session.pointDomains.get(p))]);
    const next=()=>{let i=diverse?upcoming.findIndex(p=>{const d=session.pointDomains.get(p);return d==null||!session.visitedDomains.has(d)&&!domains.has(d);}):0;
     // 見ていない面が無ければ、この回は次の地点データを読みに行く。同じ面の残りを先に始めても捨てることになる。
     if(i<0&&diverse&&session.cursor!==null&&!full)return null;
     return upcoming.splice(Math.max(0,i),1)[0];};
    // 同じ公園・道ばかり先に始めると、候補が足りたと分かる前に残りまで計算してしまう。
    const started=new Map(),place=p=>p.placeId||null;
    for(const p of [point,...ahead.keys()])if(place(p))started.set(place(p),(started.get(place(p))||0)+1);
    const left=Math.min(maxPointsPerBatch,pointLimit)-count-1;
    while(ahead.size<Math.min(lookAhead-1,left)&&upcoming.length){
     const p=next();if(!p)break;
     if(session.mapContext&&prefilter.point(plan,p,session.mapContext)===false||diverse&&enoughNearby(session.rows,p,enoughPoints))continue;
     if(enoughPoints>0&&place(p)){const n=started.get(place(p))||0;if(n>=SAME_PLACE_AHEAD)continue;started.set(place(p),n+1);}
     domains.add(session.pointDomains.get(p));
     const job=Promise.resolve().then(()=>evaluateAt(p,session.pointData.get(p)||session.data,alive));job.catch(()=>{});ahead.set(p,job);
    }
   };
   while(session.queue.length&&count<Math.min(maxPointsPerBatch,pointLimit)){
    if(!wanted())return {cancelled:true};
    if(shouldPause())break;
    // Try one seed of each proven surface domain before revisiting the same
    // walkable surface. Keep every other seed and its own page's geometry.
    if(diverse&&!(count===0&&retryWork?.kind==='point'&&session.queue[0]===retryWork.point)){
     const lower=deprioritizePoints();
     let index=session.queue.findIndex(p=>!lower(p)&&!deferred(p)&&!visited(p));
     if(index<0&&session.cursor!==null&&!full&&room())break;
     if(index<0)index=session.queue.findIndex(p=>!lower(p)&&!deferred(p));
     if(index<0)index=session.queue.findIndex(p=>!lower(p));
     if(index<0)index=session.queue.findIndex(p=>!deferred(p));
     if(index>0)session.queue.unshift(...session.queue.splice(index,1));
    }
    const point=session.queue[0],data=session.pointData.get(point)||session.data;
    const consume=()=>{session.queue.shift();session.pointData.delete(point);session.timeDeferred.delete(point);pendingPoint=null;
     const domain=session.pointDomains.get(point);if(domain!=null)session.visitedDomains.add(domain);session.pointDomains.delete(point);};
    if(session.mapContext&&!point.surveyedTargets?.includes(plan.target?.id)&&prefilter.point(plan,point,session.mapContext)===false){
     session.retryWork.delete(point);consume();session.counts.checked++;session.span=widenSpan(session.span,plan,point);session.counts.blocked++;session.counts.mapPoints++;continue;}
    if(diverse&&enoughNearby(session.rows,point,enoughPoints)){session.retryWork.delete(point);ahead.delete(point);consume();session.counts.sameArea++;continue;}
    onProgress({stage:'evaluate',...session.counts,pending:session.queue.length});
    pendingPoint=point;
    const started=ahead.get(point);ahead.delete(point);
    const job=started||evaluateAt(point,data,alive);
    if(lookAhead>1){Promise.resolve(job).catch(()=>{});startAhead(point);}
    const tested=await wait(job);
    if(!wanted())return {cancelled:true};
    // Only this explicit, non-cached transport failure is retryable. A missing
    // model, a 404 tile or an unknown structure height is not a transport retry.
    const retryable=retainFailures&&tested.status==='unverified'&&tested.upperQuality?.layer==='terrain'&&tested.upperQuality.reason==='terrain-fetch';
    if(retryable){hold(point,{kind:'point',point,data});consume();count++;continue;}
    session.retryWork.delete(point);
    consume();count++;session.counts.checked++;session.span=widenSpan(session.span,plan,point);
    if(tested.partial)session.counts.deferred++;
    if(tested.status==='model-blocked')session.counts.blocked++;else if(tested.status==='no-overlap')session.counts.noOverlap++;
    else if(tested.status==='unverified'){session.counts.unverified++;if(tested.heightUnknown)session.counts.heightUnknown++;if(tested.nearBuilding)session.counts.nearBuilding++;if(tested.obstacle)session.counts.obstacle++;}
    else if(tested.status==='outside-frame')session.counts.outsideFrame++;else if(!tested.recommend)session.counts.unknown++;
    const beforeRows=session.rows.length;let off=false,refused='';
    for(const row of [tested,...tested.additionalCandidates||[]]){
     if(!row.recommend||!allowedPoint(row.place)||!Number.isFinite(row.event?.at))continue;
     if(outsideDistance(plan,row.place)){off=true;continue;}
     // The accepted event can occur at another time/position than its inverse seed.
     const accepted=acceptCandidate(plan,row);if(accepted!==true){if(typeof accepted==='string')refused=accepted;continue;}
     // Solving may move a park seed onto a road. Check the solved kind too.
     if(!kindAllowed(row,point.placeKind))continue;
     const range=Composition.timeRange(plan);if(!range||row.event.at<range.start||row.event.at>range.end)continue;
     const id=row.id||[row.surfaceId,row.place.latitude,row.place.longitude,row.event.at].join(',');
     if(!session.seenRows.has(id)){session.seenRows.add(id);session.rows.push({...row,id,requestKey:key});}
    }
    // 内訳は地点で数える。1地点が複数の時刻を返しても1と数える。
    if(off&&session.rows.length===beforeRows)session.counts.offDistance++;
    // 採らなかった理由の名前（acceptCandidate の返す文字列）ごとに数える。
    else if(refused&&session.rows.length===beforeRows)session.counts[refused]=(session.counts[refused]||0)+1;
    if(publishFirst&&session.rows.length){
     publishFirst=false;
     // The first verified row can be selected immediately. Save its position in the
     // search before showing it, just as with the later completed batches.
     session.lastResult=result(session);
     onFirstResult(session.lastResult);
    }
    if(onRows&&session.rows.length>beforeRows){session.lastResult=result(session);onRows(session.lastResult);}
    await yieldTask();
   }
   session.lastResult=result(session);return session.lastResult;
  }finally{
   batchOpen=false;ahead.clear();
   // A slow location must not starve every other location on each Continue.
   // Retain its exact source data and retry it after untried work; cancellation
   // by the user keeps the original pending position instead.
   if(pendingPoint&&deferTimedOut()){
    const index=session.queue.indexOf(pendingPoint);
    if(index>=0){session.queue.push(...session.queue.splice(index,1));session.timeDeferred.add(pendingPoint);}
   }
   session.busy=false;
  }
  }catch(error){if(!wanted())return {cancelled:true};throw error;}
 }
 // Yield between batches. The normal search ends at the place quota, source
 // exhaustion or a recoverable stall. Callers may opt into a diagnostic deadline.
 async function searchRecommended(plan,{hardBudgetMs=Infinity,mapBudgetMs=2000,targetPlaces=10,maxEvaluations=Infinity,countPlaces=rows=>rows.length,onPage=()=>{},onBatchStart=()=>{},...options}={}){
  if(plan.compositionInvalid)throw Error('invalid-composition');
  const key=requestKey(plan),active=sessions.get(key);
  if(active?.busy&&active.current?.()!==false)return {cancelled:true,reason:'busy'};
  const started=now(),deadline=started+Math.max(1,hardBudgetMs),own=new AbortController();
  const external=()=>!options.signal?.aborted&&(options.isCurrent?.()??true);
  const cancel=()=>own.abort();options.signal?.addEventListener('abort',cancel,{once:true});
  if(options.signal?.aborted)cancel();const timer=Number.isFinite(deadline)?setTimeout(cancel,deadline-started):null;
  let page,more=!!options.more,places=countPlaces(active?.rows||[]),reason=null;
  const initialChecked=active?.counts.checked||0,cursors=new Set();
  // Retry only failures present when the user started this action. A failed
  // request cannot recursively schedule itself throughout the foreground job.
  const retries=new Set(more?active?.retryWork.keys():[]);
  const publish=p=>{page=p;places=countPlaces(p.rows);onPage(p,places);};
  // Continue means more new choices, not an immediate stop at the old quota.
  const goal=places+targetPlaces;
  try{
   while(external()&&!own.signal.aborted&&now()<deadline){
    const session=sessions.get(key),checked=(session?.counts.checked||0)-initialChecked;
    if(checked>=maxEvaluations){reason='point-budget';break;}
    const room=!session||session.queue.length+session.retryWork.size<maxDeferredPoints;
    const work=session?[...session.retryWork.values()]:[],sourceFits=room||!session.queue.length&&!work.some(item=>item.kind==='point');
    const retryWork=work.find(item=>retries.has(item.id)&&item.retryAt<=now()&&(item.kind==='point'||sourceFits));
    if(session?.started&&!session.queue.length&&!retryWork){
     if(session.retryAt>now()||session.retryWork.size&&(!room||session.cursor===null)){reason='source-wait';break;}
    }
    onBatchStart();
    const next=await search(plan,{...options,signal:own.signal,deadline,more,retryFailed:false,retryWork,retainFailures:true,onRows:publish,prioritizeKnown:true,diverse:true,mapBudgetMs,
     deferTimedOut:()=>external()&&(own.signal.aborted||now()>=deadline),
     pointLimit:Math.min(maxPointsPerBatch,maxEvaluations-checked),shouldPause:()=>places>=goal||(sessions.get(key)?.counts.checked||0)-initialChecked>=maxEvaluations,
     providerOptions:{maxTiles:12,maxPoints:320}});
    if(!external())return {cancelled:true};
    if(next.cancelled){if(next.reason==='busy'||next.reason==='stale-owner')return next;break;}
    if(retryWork){const retained=sessions.get(key)?.retryWork.get(retryWork.id);if(!retained||retained.attempts!==retryWork.attempts)retries.delete(retryWork.id);}
    page=next;places=countPlaces(page.rows);
    if(!page.canContinue)return page;
    if(places>=goal){reason='enough-places';break;}
    onPage(page,places);
    // Cooling sources resume on a later user action; never wait a minute here.
    if(!page.coverage.pendingPoints&&page.retryAt>now()){reason='source-wait';break;}
    const retryProgress=[...sessions.get(key).retryWork.values()].map(work=>[work.kind,work.attempts,work.cursor]);
    const cursor=JSON.stringify([page.coverage.nextCursor,page.counts.checked,retryProgress]);
    if(cursors.has(cursor)){reason='source-stalled';break;}cursors.add(cursor);
    more=true;await yieldTask();
   }
  }catch(error){if(external()&&!own.signal.aborted&&now()<deadline)throw error;}
  finally{if(timer!==null)clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);own.abort();}
  if(!external())return {cancelled:true};
  let session=sessions.get(key);if(!session){session=fresh(key,null);sessions.set(key,session);while(sessions.size>4)sessions.delete(sessions.keys().next().value);}
  page=result(session);if(session.started&&!page.canContinue)return page;
  const paused={...page,paused:true,pauseReason:reason||'time-budget',stalled:reason==='source-stalled',jobStatus:'paused',canContinue:true,elapsedMs:Math.max(0,now()-started)};
  session.lastResult=paused;
  return paused;
 }
 // Drain scheduled pages and point batches as one cancellable foreground search.
 // onPage(page): each finished page with every row found so far, so a long search can show its rows as it goes.
 async function searchAll(plan,{onBatchStart=()=>{},onPage=()=>{},...options}={}){
  const wanted=()=>!options.signal?.aborted&&(options.isCurrent?.()??true);
  const cursors=new Set();let more=!!options.more,waits=0;
  while(wanted()){
   onBatchStart();
   const page=await search(plan,{...options,more,retryFailed:false,onFirstResult:onPage});
   if(!wanted()||page.cancelled)return {cancelled:true};
   if(!page.canContinue)return page;
   onPage(page);
   // The place source asked to wait (Overpass cooling down): wait, then fetch the regions it left. Three waits at most;
   // a busier Overpass ends the search with its regions reported as not fetched.
   const waitMs=(page.retryAt||0)-Date.now();
   if(!page.coverage.pendingPoints&&waitMs>0&&waits<3){waits++;options.onProgress?.({stage:'places-wait',waitMs,...page.counts});for(const end=Date.now()+waitMs+250;Date.now()<end;){if(!wanted())return {cancelled:true};await new Promise(r=>setTimeout(r,Math.min(250,end-Date.now())));}more=true;
   continue;}
   if(!page.coverage.pendingPoints){
    const cursor=JSON.stringify(page.coverage.nextCursor);
    if(cursors.has(cursor)){const stalled={...page,stalled:true};sessions.get(page.requestKey).lastResult=stalled;return stalled;}
    cursors.add(cursor);
   }
   more=true;await yieldTask();
  }
  return {cancelled:true};
 }
 function result(s){
  const retry=[...s.retryWork.values()],sourceFits=s.queue.length+retry.length<maxDeferredPoints||!s.queue.length&&!retry.some(work=>work.kind==='point');
  const eligible=retry.filter(work=>work.kind==='point'||sourceFits),retryAt=eligible.length?Math.min(...eligible.map(work=>work.retryAt)):0;
  const waitsForRetry=!s.queue.length&&(s.cursor===null||s.retryWork.size>=maxDeferredPoints);
  return {rows:s.rows.slice(),counts:{...s.counts},retryAt:Math.max(s.retryAt||0,waitsForRetry?retryAt:0),requestKey:s.key,cached:false,limited:true,coverageStatus:'partial',jobStatus:'complete',
   canContinue:s.queue.length>0||s.cursor!==null||retry.length>0,coverage:{regions:s.regions.length,...(s.span?{span:s.span}:{}),loaded:s.coverage,pendingPoints:s.queue.length,timeDeferredPoints:s.timeDeferred.size,
   retryPending:retry.length,retryPoints:retry.filter(work=>work.kind==='point').length,retrySources:retry.filter(work=>work.kind==='source').length,
   nextCursor:s.cursor,approximateInverse:true},dataVersion:'generic-v1'};
 }
 return {search,searchAll,searchRecommended,restart,cached:plan=>{const s=sessions.get(requestKey(plan));return s?.lastResult?{...s.lastResult,rows:s.lastResult.rows.slice(),cached:true}:null;},clear:()=>sessions.clear(),
  // A result kept across a page reload (iOS drops a backgrounded page). It only answers cached(); continuing searches afresh.
  prime:(plan,saved)=>{const key=requestKey(plan),existing=sessions.get(key);
   if(!saved||!Array.isArray(saved.rows)||saved.requestKey!==key||existing?.lastResult||existing?.busy&&existing.current?.()!==false)return false;
   const rows=saved.rows.slice(),session=fresh(key,null,{...saved,rows,cached:false});
   session.rows=rows.slice();
   session.seenRows=new Set(rows.map(row=>row?.id).filter(id=>id!=null));
   sessions.set(key,session);while(sessions.size>4)sessions.delete(sessions.keys().next().value);return true;}};
}
api.outsideDistance=outsideDistance;api.requestKey=requestKey;api.regionsFor=regionsFor;api.createGenericSearch=createGenericSearch;
if(typeof module==='object'&&module.exports)module.exports={requestKey,regionsFor,createGenericSearch,bandSeeds,distanceSeeds};
})(globalThis);
