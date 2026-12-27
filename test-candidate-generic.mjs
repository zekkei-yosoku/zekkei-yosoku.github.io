import './astronotes-core.js'; // 候補探索の部品はブラウザと同じく core（globalThis.AstroNotes）を先に読む
import './test-fixtures/candidate-bytes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const require=createRequire(import.meta.url),G=require('./astronotes-terrain.js');
const {createLive}=require('./src/features/candidates/live-terrain.js');
const {createGeneric,lensCheck,standingMetadata}=require('./src/features/candidates/generic-evaluator.js');
const {requestKey,createGenericSearch,regionsFor}=require('./src/features/candidates/generic-search.js');
const C=require('./src/features/candidates/composition.js');
const M=require('./src/features/candidates/model-evaluator.js'),A=require('./astronotes-align.js');
const dem=value=>Array(65536).fill(value).join(',');

test('live DEM preserves missing pixels, true zero, lower-resolution provenance and retries',async()=>{
 let calls=0;const t=createLive({geo:G,fetchImpl:async url=>{calls++;return {ok:true,text:async()=>dem(url.includes('/dem/')?'0':'e')};}});
 // GSI names the 10 m layer "dem" (xyz/dem/14); "dem10b" is not served (404).
 const s=await t.sample({latitude:35,longitude:139});assert.equal(s.height,0);assert.equal(s.layer,'dem');assert(!/dem10b/.test(String(t.stats?.())));assert.equal(calls,4);
 await t.sample({latitude:35,longitude:139});assert.equal(calls,4);
 const unknown=createLive({geo:G,fetchImpl:async()=>({ok:true,text:async()=>dem('e')})});assert.equal((await unknown.sample({latitude:35,longitude:139})).height,null);
 let failed=true;const retry=createLive({geo:G,fetchImpl:async()=>{if(failed)throw Error('offline');return {ok:true,text:async()=>dem('12')};}});assert.equal((await retry.sample({latitude:35,longitude:139})).height,null);failed=false;assert.equal((await retry.sample({latitude:35,longitude:139})).height,12);
});

test('DEM completed tiles use an LRU independent of the read budget and invalidate the peek shortcut',async()=>{
 let calls=0;const t=createLive({geo:G,maxTiles:3,maxCachedTiles:2,layers:[['dem',14]],fetchImpl:async()=>{calls++;return {ok:true,text:async()=>dem(5)};}}),p=i=>({latitude:35,longitude:139+i*.03});
 await t.at(p(0));await t.at(p(1));assert.equal(t.peek(p(0)),5,'peek refreshes recency');
 await t.at(p(2));assert.equal(t.peek(p(1)),undefined,'least recently used tile was released');assert.equal(t.peek(p(0)),5);
 assert.equal(await t.at(p(1)),5,'evicted ground can be read again even at the unique-read budget');
 assert.equal(t.stats().fetched,3);assert.equal(calls,4);assert.equal(t.stats().cachedTiles,2);assert.equal(t.stats().pendingTiles,0);
 assert.equal((await t.sample(p(3))).reason,'terrain-budget','new ground still obeys the original budget');
 t.resetBudget();await t.at(p(3));await t.at(p(4));assert.equal(t.peek(p(0)),undefined,'last-per-layer shortcut must not retain an evicted tile');
});

test('DEM pending reads remain shared while completed tiles are evicted',async()=>{
 const release=new Map();let calls=0;const t=createLive({geo:G,maxTiles:8,maxCachedTiles:1,layers:[['dem',14]],fetchImpl:url=>{calls++;return new Promise(resolve=>release.set(url,()=>resolve({ok:true,text:async()=>dem(7)})));}}),p=i=>({latitude:35,longitude:139+i*.03});
 const first=t.at(p(0)),joined=t.at(p(0)),second=t.at(p(1));assert.equal(calls,2);assert.equal(t.stats().pendingTiles,2);
 const jobs=[...release.values()];jobs[1]();assert.equal(await second,7);assert.equal(t.stats().cachedTiles,1);assert.equal(t.stats().pendingTiles,1);
 const joinedAgain=t.at(p(0));assert.equal(calls,2,'pending key survives pressure from completed reads');jobs[0]();
 assert.deepEqual(await Promise.all([first,joined,joinedAgain]),[7,7,7]);assert.equal(t.stats().pendingTiles,0);assert.equal(t.stats().cachedTiles,1);
 assert.equal(t.peek(p(1)),undefined);assert.equal(t.peek(p(0)),7);
});

test('DEM eviction preserves multi-layer missingness and repeated long-ray results',async()=>{
 const t=createLive({geo:G,maxTiles:4,maxCachedTiles:2,layers:[['dem5a',15],['dem',14]],fetchImpl:async url=>({ok:true,text:async()=>dem(url.includes('/dem5a/')?'e':0)})}),p=i=>({latitude:35,longitude:139+i*.03});
 assert.equal(await t.at(p(0)),0);assert.equal(t.peek(p(0)),0);assert.equal(await t.at(p(1)),0);
 assert.equal(t.peek(p(0),{seaAsZero:true}),undefined,'unread or evicted ground is not sea');
 assert.equal(await t.at(p(0)),0);assert.equal(t.stats().fetched,4);assert.equal(t.peek(p(0)),0);
 const input={latitude:35.69,longitude:139.85,elevation:8,eyeM:1.5},ray={azimuth:87,altitude:0,maxM:12000};
 const reader=n=>createLive({geo:G,maxTiles:96,maxCachedTiles:n,fetchImpl:async()=>({ok:true,text:async()=>dem(0)})});
 const tiny=reader(1),roomy=reader(128),expected=await roomy.trace(input,ray);
 assert.deepEqual(await tiny.trace(input,ray),expected);const unique=tiny.stats().fetched;
 assert.deepEqual(await tiny.trace(input,ray),expected);assert.equal(tiny.stats().fetched,unique,'re-reading evicted tiles does not shorten the second ray');
 assert.equal(tiny.stats().cachedTiles,1);
});

test('a line over water pixels (no value in any layer) takes the last bank height instead of failing',async()=>{
 // Each tile: the north half has no value (a river surface), the south half is ground at 5 m.
 const half=Array.from({length:256},(_,r)=>Array(256).fill(r<128?'e':'5').join(',')).join('\n');
 const t=createLive({geo:G,fetchImpl:async()=>({ok:true,text:async()=>half})}),p={latitude:35.0001,longitude:139.0001,elevation:5,eyeM:1.5};
 const r=await t.trace(p,{azimuth:0,altitude:1,maxM:3000});
 assert.notEqual(r.status,undefined);assert(r.checked>0);assert.equal(r.status,'model-clear');
});

test('terrain budget and cancellation do not turn unread terrain into a clear ray',async()=>{
 const t=createLive({geo:G,maxTiles:0,fetchImpl:async()=>{throw Error('must not call');}}),p={latitude:35,longitude:139,elevation:30,eyeM:1.5};
 const r=await t.trace(p,{azimuth:0,altitude:10,maxM:1000});assert.equal(r.status,'unknown');assert(r.partial);
 await assert.rejects(t.trace(p,{azimuth:0,altitude:10,maxM:1000,isCurrent:()=>false}),/cancelled/);
});

test('DEM foreground occluder blocks while known flat ground permits a model ray beyond 20km',async()=>{
 const mountain=createLive({geo:G,fetchImpl:async()=>({ok:true,text:async()=>dem('100')})});
 const p={latitude:35,longitude:139,elevation:0,eyeM:1.5};assert((await mountain.trace(p,{azimuth:0,altitude:1,maxM:1000})).hit);
 const flat=createLive({geo:G,fetchImpl:async()=>({ok:true,text:async()=>dem('0')})});const r=await flat.trace(p,{azimuth:0,altitude:10,maxM:21000});assert.equal(r.status,'model-clear');assert(r.scopeM>=21000);
});
test('long native DEM traces overlap reads, keep the ordered result and cancel unused work',async()=>{
 const from={latitude:35.69,longitude:139.85,elevation:8,eyeM:1.5},ray={azimuth:87,altitude:0,maxM:12000};
 const low=dem('0'),high=dem('100');
 function reader({blocked=false,cancel,lookAhead=true}={}){
  let active=0,peak=0,calls=0,cancelled=0;
  const terrain=createLive({geo:G,lookAhead,fetchImpl:async(url,{signal})=>{
   calls++;active++;peak=Math.max(peak,active);
   try{
    if(active===2&&cancel&&!cancel.signal.aborted)queueMicrotask(()=>cancel.abort());
    if(cancel&&!cancel.signal.aborted)await new Promise(resolve=>{
     const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};
     const timer=setTimeout(done,0);signal.addEventListener('abort',done,{once:true});
    });
    else await Promise.resolve();
    if(signal.aborted){cancelled++;throw Error('aborted');}
    return {ok:true,text:async()=>blocked?high:low};
   }finally{active--;}
  }});
  return {terrain,stats:()=>({peak,calls,cancelled,active})};
 }
 const long=reader(),first=await long.terrain.trace(from,ray);
 assert.equal(first.status,'model-clear');
 assert(long.stats().peak>1&&long.stats().peak<=7,'reads ahead, but only a few tiles: '+long.stats().peak);
 assert.equal(long.stats().calls,long.terrain.stats().fetched);
 const serial=reader({lookAhead:false});
 assert.deepEqual(await serial.terrain.trace(from,ray),first);
 assert.equal(serial.stats().peak,1);
 assert.equal(serial.stats().calls,long.stats().calls);
 assert.deepEqual(await long.terrain.trace(from,ray),first);
 const blocked=reader({blocked:true});
 assert.equal((await blocked.terrain.trace(from,ray)).status,'blocked');
 assert.equal(blocked.stats().calls,1);
 const controller=new AbortController(),stop=reader({cancel:controller});
 await assert.rejects(stop.terrain.trace(from,{...ray,signal:controller.signal}),/candidate-cancelled/);
 assert(stop.stats().cancelled>0);
 assert.equal(stop.stats().active,0);
 assert.deepEqual(await stop.terrain.trace(from,ray),first);
});
test('terrain immediately before a target endpoint remains unknown rather than falsely clear, and blocks an ordinary sky ray',async()=>{
 const start={latitude:35,longitude:139,elevation:0,eyeM:1.5},end={...G.destination(35,139,0,.1),elevation:20},obstacle=G.destination(35,139,0,.098);
 const z=15,px=Math.floor((obstacle.longitude+180)/360*256*2**z),py=Math.floor((1-Math.asinh(Math.tan(obstacle.latitude*Math.PI/180))/Math.PI)/2*256*2**z);
 const terrain=createLive({geo:G,fetchImpl:async url=>{const match=url.match(/\/(\d+)\/(\d+)\/(\d+)\.txt$/),values=Array(65536).fill('0');if(+match[1]===z&&+match[2]===Math.floor(px/256)&&+match[3]===Math.floor(py/256))values[(py%256)*256+px%256]='100';return {ok:true,text:async()=>values.join(',')};}});
 const altitude=Math.atan2(20-1.5,100)*180/Math.PI,r=await terrain.trace(start,{azimuth:0,altitude,maxM:100,endpoint:end});
 assert.equal(r.status,'unknown');assert.equal(r.endpointContactUncertain,true);assert.equal(r.hit,null);assert(r.minMarginM<0);
 const celestial=await terrain.trace(start,{azimuth:0,altitude,maxM:100});assert.equal(celestial.status,'blocked');assert(celestial.hit.distanceM>90);
});

const target={id:'user-arbitrary',latitude:35.01,longitude:139,parts:[{id:'tip',m:110}]};
const align={geometryFrom:()=>({azimuth:0,angle:10,topM:110,distanceKm:1}),viewProjector:(az,alt)=>(a,h)=>[a-az,h-alt],viewUnprojector:(az,alt)=>(x,y)=>[az+x,alt+y],towerOutline:()=>null};
const bodies={definition:id=>({id,limbs:['sun','moon'].includes(id)}),ensure:async()=>{},nearAngle:()=>.5,state:(id,t,p)=>({azimuth:0,apparentAltitude:10,angularRadius:id==='sirius'?0:.25})};
const plan={target,body:'moon',at:0,timeSpec:{kind:'instant',at:0},partId:'tip'};
const point={latitude:35,longitude:139,groundM:50,surfaceAglM:20,surfaceElevationM:70,eyeM:1.5,standingSurfaceKnown:true,accessKnown:false,surfaceId:'deck',placeKind:'viewpoint',nonTerrainStructure:true,surfaceHeightM:20};
const unknownTerrain={at:async()=>50,trace:async()=>({status:'unknown',missing:1})};
// A clear line needs every part known: terrain, building heights and the target's outline.
const openTerrain={at:async()=>50,trace:async()=>({status:'model-clear',checked:1,missing:0})},openHeights={trace:async()=>({status:'clear',heights:'plateau'})};
const outlined={...align,towerOutline:()=>({known:true,polygons:[[[-.001,0],[.001,0],[.001,10],[-.001,10]]]})};
test('search skips obstruction work only for a proven fixed-time miss at a fixed standing point',async()=>{
 const farBodies={...bodies,state:()=>({azimuth:3,apparentAltitude:10,angularRadius:.25})};
 let traces=0;
 const model=createGeneric({align:outlined,bodies:farBodies,geo:G,terrain:openTerrain,
  heights:{trace:async()=>{traces++;return {status:'blocked'};}},angularPrefilter:true,yieldTask:async()=>{}});
 const exact=await model.evaluate(plan,point,{});
 assert.equal(exact.status,'no-overlap');assert.equal(exact.reason,'angular-prefilter');assert.equal(traces,0);
 const movable={...point,nonTerrainStructure:false,surfaceElevationM:null,surfaceAglM:0,surfaceHeightM:0};
 const blocked=await model.evaluate(plan,movable,{});
 assert.equal(blocked.reason,'target-line-blocked');assert.equal(traces,1);
 const window={...plan,timeSpec:{kind:'window',start:0,end:60000}};
 // A span is skipped only when the body stays away for all of it (2026-12-27).
 const away=await model.evaluate(window,point,{});assert.equal(away.reason,'angular-prefilter');assert.equal(traces,1);
 const passing=createGeneric({align:outlined,bodies:{...bodies,state:(id,t)=>({azimuth:3-t/20000,apparentAltitude:10,angularRadius:.25})},geo:G,terrain:openTerrain,
  heights:{trace:async()=>{traces++;return {status:'blocked'};}},angularPrefilter:true,yieldTask:async()=>{}});
 const interval=await passing.evaluate(window,point,{});
 assert.equal(interval.reason,'target-line-blocked');assert.equal(traces,2);
 await assert.rejects(model.evaluate(plan,point,{},{isCurrent:()=>false}),/candidate-cancelled/);
 assert.equal(traces,2);
});
test('an unconfirmed line is not a candidate; a confirmed one keeps the arbitrary anchor and floor height',async()=>{
 const unknown=await createGeneric({align,bodies,geo:G,terrain:unknownTerrain,yieldTask:async()=>{}}).evaluate(plan,point,{});
 assert.equal(unknown.recommend,false);assert.equal(unknown.status,'unverified');
 const model=createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:openHeights,yieldTask:async()=>{}}),r=await model.evaluate(plan,point,{});
 assert(r.recommend);assert.equal(r.status,'model-visible');assert.equal(r.quality.visibility,'model-clear');assert.equal(r.quality.buildingHeights,'plateau');assert.equal(r.quality.targetAngleDeg,10);assert.equal(r.assumedObserver.elevation,70);assert.equal(r.place.groundManualM,50);assert.equal(r.place.standAglM,21.5);assert.deepEqual(r.place.decks,[]);assert.equal(r.event.at,0);
 assert.equal((await model.evaluate(plan,{...point,access:'private'},{})).recommend,false);
});
test('a point star hidden by the actual outline cannot be recommended as a visible alignment',async()=>{
 const outlined={...align,towerOutline:()=>({known:true,schematic:false,polygons:[[[-1,9],[1,9],[1,11],[-1,11]]]})};
 const model=createGeneric({align:outlined,bodies,geo:G,terrain:unknownTerrain,yieldTask:async()=>{}}),r=await model.evaluate({...plan,body:'sirius'},point,{});assert.equal(r.recommend,false);assert(['no-overlap','model-blocked'].includes(r.status));
});
test('terrain behind the target is evaluated for the celestial rays',async()=>{
 const lengths=[],terrain={at:async()=>50,trace:async(o,r)=>{lengths.push(r.maxM);return r.endpoint?{status:'model-clear'}:{status:'blocked',hit:{distanceM:2000}};}};
 // The sky lines are traced once the line to the target itself is confirmed.
 const model=createGeneric({align:outlined,bodies,geo:G,terrain,heights:openHeights,yieldTask:async()=>{}});assert.equal((await model.evaluate(plan,point,{})).recommend,false);assert(lengths.some(m=>m>1000));
});
test('FOV uses actual sensor, rotation and crop without changing celestial geometry',()=>{
 const geometry=align.geometryFrom(),state={azimuth:2,apparentAltitude:10,angularRadius:.25},p={...plan,lens:{mode:'required',sensorWidth:36,sensorHeight:24,focal:200,targetExtent:'anchor'}};
 const wide=lensCheck(p,point,state,geometry,align);assert(wide.fits);const narrow=lensCheck({...p,lens:{...p.lens,focal:1000}},point,state,geometry,align);assert(!narrow.fits);assert.equal(state.azimuth,2);
 const missing=lensCheck({...p,lens:{...p.lens,targetExtent:'whole'}},point,state,geometry,align);assert.equal(missing.status,'unknown');assert(!missing.fits);
});
test('request identity includes fixed time, focal length, crop, orientation, target height and secondary conditions',()=>{
 const p={...plan,owner:'fixture'};for(const change of [{timeSpec:{kind:'instant',at:1}},{lens:{focal:200}},{lens:{crop:2}},{lens:{portrait:true}},{target:{...target,parts:[{id:'tip',m:111}]}},{extraTargets:[target],requireAllTargets:true},{includeRoads:true}])assert.notEqual(requestKey({...p,...change}),requestKey(p));
 assert.equal(requestKey({...p,includeRoads:false}),requestKey(p));
});
test('generic queue is resumable and keeps event-position pairs; cancellation never publishes late results',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{let calls=0;const provider={load:async()=>({points:[{...point,latitude:35},{...point,latitude:35.001}],coverage:{nextCursor:null}})},engine=createGenericSearch({provider,bodies,maxPointsPerBatch:1,evaluate:async(p,pt)=>{calls++;return {recommend:true,id:String(pt.latitude),place:pt,event:{at:0}};},yieldTask:async()=>{}});
  const first=await engine.search(plan);assert.equal(first.rows.length,1);assert(first.canContinue);const next=await engine.search(plan,{more:true});assert.equal(next.rows.length,2);assert(!next.canContinue);assert.equal(calls,2);assert.equal(next.rows[0].place.latitude,35);assert.equal(next.rows[1].place.latitude,35.001);assert.equal(next.coverageStatus,'partial');
  let current=true;const cancelled=createGenericSearch({provider,bodies,evaluate:async()=>{current=false;return {recommend:true,place:point,event:{at:0}};}});assert((await cancelled.search(plan,{isCurrent:()=>current})).cancelled);
 }finally{C.inverseSeeds=original;}
});

test('invalid composition cannot restore valid candidates or start IO, and recovery reuses the valid cache',async()=>{
 const original=C.inverseSeeds,calls={inverse:0,body:0,provider:0,evaluate:0};
 C.inverseSeeds=async()=>{calls.inverse++;return {seeds:[{latitude:35,longitude:139,radiusM:300}],partial:true};};
 try{
  const engine=createGenericSearch({
   provider:{load:async()=>{calls.provider++;return {points:[point],coverage:{nextCursor:null}};}},
   bodies:{...bodies,ensure:async()=>{calls.body++;}},
   evaluate:async()=>{calls.evaluate++;return {recommend:true,id:'valid-composition',place:point,event:{at:0}};},
   yieldTask:async()=>{}
  });
  const valid={...plan,composition:{heightM:110,xM:0,limb:'lower'}},first=await engine.search(valid);
  assert.equal(first.rows.length,1);assert.deepEqual(calls,{inverse:1,body:1,provider:1,evaluate:1});
  const invalid={...valid,compositionInvalid:true,invalidDraft:{height:'800',x:'0'}};
  assert.notEqual(requestKey(invalid),requestKey(valid));assert.equal(engine.cached(invalid),null);
  await assert.rejects(engine.search(invalid),/invalid-composition/);
  await assert.rejects(engine.search(invalid,{more:true}),/invalid-composition/);
  assert.deepEqual(calls,{inverse:1,body:1,provider:1,evaluate:1},'invalid input must not call any IO or evaluation port');
  const recovered={...invalid,compositionInvalid:false,invalidDraft:null};
  assert.equal(requestKey(recovered),requestKey(valid));assert.deepEqual(engine.cached(recovered).rows,first.rows);
  const reused=await engine.search(recovered);assert(reused.cached);assert.deepEqual(reused.rows,first.rows);
  assert.deepEqual(calls,{inverse:1,body:1,provider:1,evaluate:1},'recovery preserves the completed valid result');
 }finally{C.inverseSeeds=original;}
});

const completeIndex={grid:{},buildings:[],coverageMeshes:[{provided:true,bbox:[138,34,140,36]}]};
const clearTerrain={at:async()=>50,trace:async()=>({status:'model-clear',checked:1,missing:0})};
const clearOutline={...align,towerOutline:()=>({known:true,schematic:false,polygons:[[[-1,8],[1,8],[1,9],[-1,9]]]})};
const solution=(angle=10)=>({observer:{...point,elevation:70},event:{at:0},geometry:{azimuth:0,angle,topM:110,distanceKm:.1},anchor:target});
test('complete source bounds never promote an untraced near-zenith building ray to clear',async()=>{
 const highBodies={...bodies,state:()=>({azimuth:0,apparentAltitude:89.5,angularRadius:0})};
 const model=createGeneric({align:clearOutline,bodies:highBodies,geo:G,terrain:clearTerrain,index:completeIndex,yieldTask:async()=>{}});
 const result=await model.visibility({...plan,body:'sirius'},solution(89.5));
 assert.equal(result.status,'unknown');assert.equal(result.target.buildings.complete,true);assert.equal(result.target.buildings.evaluated,false);assert.equal(result.target.buildings.status,'unknown');assert(result.rays.every(r=>r.status==='unknown'));
});
test('unresolved target-complex contacts and earlier own surfaces remain unknown; only identified terminal contact can clear',async()=>{
 const original=M.trace;
 try{
  for(const [polygonId,fraction,expected]of [['unidentified',1,'unknown'],['documented',.5,'unknown'],['documented',1,'model-clear']]){
   M.trace=(index,observer,ray)=>({faces:1,buildingsChecked:1,hit:null,targetContacts:ray.endpoint?[{polygonId,distanceM:ray.maxM*fraction}]:[]});
   const index={...completeIndex,targetAssociations:{[target.id]:{targetSurfacePolygonIds:['documented']}}},model=createGeneric({align:clearOutline,bodies:{...bodies,state:()=>({azimuth:0,apparentAltitude:10,angularRadius:0})},geo:G,terrain:clearTerrain,index,yieldTask:async()=>{}});
   const r=await model.visibility({...plan,body:'sirius'},solution());assert.equal(r.status,expected);assert.equal(r.target.buildings.unresolvedTargetContacts,expected==='unknown');
  }
 }finally{M.trace=original;}
});
test('visibility cache changes with atmosphere and the actual celestial state, even when targetK is unchanged',async()=>{
 let altitude=10,calls=0;const mutableBodies={...bodies,state:()=>({azimuth:0,apparentAltitude:altitude,angularRadius:0})},terrain={...clearTerrain,trace:async(o,r)=>{calls++;return !r.endpoint&&r.altitude>10.1?{status:'blocked',hit:{distanceM:100}}:{status:'model-clear',checked:1,missing:0};}};
 const model=createGeneric({align:clearOutline,bodies:mutableBodies,geo:G,terrain,index:completeIndex,yieldTask:async()=>{}}),p={...plan,body:'sirius',atmosphere:'manual-1010hPa'};
 assert.equal((await model.visibility(p,solution())).status,'model-clear');const first=calls;
 assert.equal((await model.visibility({...p,atmosphere:'manual-980hPa'},solution())).status,'model-clear');assert(calls>first);
 altitude=10.2;assert.equal((await model.visibility({...p,atmosphere:'manual-980hPa'},solution())).status,'blocked');
});
test('scene FOV shares the renderer target-centred window and normalized pan rather than centring the target tip',()=>{
 const shape={known:true,schematic:false,topAngle:10,baseAngle:0,viewBaseAngle:0,polygons:[[[-1,0],[1,0],[1,10],[-1,10]]]},sceneAlign={...align,viewProjector:A.viewProjector,viewUnprojector:A.viewUnprojector,viewWindow:A.viewWindow,towerOutline:()=>shape},state={azimuth:0,apparentAltitude:10,angularRadius:.25};
 const lens={mode:'required',focal:80,sensorWidth:36,sensorHeight:24,targetExtent:'whole',viewModel:'scene',aspect:1.1,pan:[0,0]},r=lensCheck({...plan,lens},point,state,align.geometryFrom(),sceneAlign);
 assert(r.fits);assert(r.axis.altitude<8&&r.axis.altitude>3);
 const moved=lensCheck({...plan,lens:{...lens,pan:[.1,.2]}},point,state,align.geometryFrom(),sceneAlign),win=A.viewWindow({azimuth:0,baseAngle:0,topAngle:10,radiusDeg:.25,aspect:1.1,include:[10]}),halfH=Math.max(24/(2*80)/(Math.PI/180),36/(2*80)/(Math.PI/180)/1.1)*1.12;
 const expected=A.viewUnprojector(win.az0,win.alt0)(-2*halfH*1.1*.1,2*halfH*.2);assert(Math.abs(moved.axis.azimuth-expected[0])<1e-10);assert(Math.abs(moved.axis.altitude-expected[1])<1e-10);
});
test('secondary targets use the primary camera axis and cannot each centre a different photograph',async()=>{
 const extra={...target,id:'second',longitude:139.01},testAlign={...outlined,geometryFrom:(o,t)=>({azimuth:t.id==='second'?5.2:0,angle:10,topM:110,distanceKm:1})},testBodies={...bodies,state:()=>({azimuth:.5,apparentAltitude:10,angularRadius:.25})};
 const model=createGeneric({align:testAlign,bodies:testBodies,geo:G,terrain:openTerrain,heights:openHeights,yieldTask:async()=>{}}),p={...plan,extraTargets:[extra],lens:{mode:'required',sensorWidth:36,sensorHeight:24,focal:36/(10*Math.PI/180),targetExtent:'anchor'}};
 const optional=await model.evaluate(p,point,{});assert(optional.recommend);assert.equal(optional.extraTargets[0].frame.status,'outside');assert.deepEqual(optional.extraTargets[0].frame.axis,optional.frame.axis);
 const required=await model.evaluate({...p,requireAllTargets:true},point,{});assert.equal(required.recommend,false);assert.equal(required.status,'outside-frame');
});
test('secondary obstruction is evaluated at the same event and observer; required blocked target is excluded',async()=>{
 const extra={...target,id:'second',longitude:139.01},seen=[],terrain={...clearTerrain,trace:async(o,r)=>{seen.push({observer:o,ray:r});return r.endpoint?.longitude===extra.longitude?{status:'blocked',hit:{distanceM:500}}:{status:'model-clear',checked:1,missing:0};}};
 const model=createGeneric({align:outlined,bodies,geo:G,terrain,heights:openHeights,yieldTask:async()=>{}}),p={...plan,extraTargets:[extra]};
 const r=await model.evaluate(p,point,{});assert(r.recommend);assert.equal(r.extraTargets[0].visibility,'blocked');assert.equal(r.extraTargets[0].at,r.event.at);assert.equal(r.extraTargets[0].observer.elevation,r.assumedObserver.elevation);assert(seen.some(x=>x.ray.endpoint?.longitude===extra.longitude));assert.equal(r.status,'visible-partial');
 assert.equal((await model.evaluate({...p,requireAllTargets:true},point,{})).status,'model-blocked');
});
test('visibility reuses the event sky across targets and refreshes it after weather changes during tracing',async()=>{
 const oldAtmosphere=globalThis.AstroNotesAtmosphere,candidate={...plan,extraTargets:[
  {...target,id:'second',longitude:139.01},{...target,id:'third',longitude:139.02}
 ]};
 try{
  for(const changeWeather of [false,true]){
   let weather=0,calls=0;
   const rayAltitudes=new Map();
   globalThis.AstroNotesAtmosphere={...oldAtmosphere,dataKey:()=>weather};
   const weatherBodies={...bodies,state:(id,at,observer)=>{
    if(id==='moon'&&at===plan.at)calls++;
    return {...bodies.state(id,at,observer),apparentAltitude:10+weather};
   }};
   const terrain={...clearTerrain,trace:async(o,ray)=>{
    if(!ray.endpoint&&!rayAltitudes.has(ray.targetKey)){
     rayAltitudes.set(ray.targetKey,ray.altitude);
     if(changeWeather&&ray.targetKey===target.id)weather=1;
    }
    return {status:'model-clear'};
   }};
   const result=await createGeneric({align:outlined,bodies:weatherBodies,geo:G,terrain,heights:openHeights,yieldTask:async()=>{}}).evaluate(candidate,point,{});
   assert.equal(result.status,'model-visible');
   assert.deepEqual(result.extraTargets.map(x=>[x.id,x.at,x.visibility]),[['second',0,'model-clear'],['third',0,'model-clear']]);
   assert.equal(calls,changeWeather?3:2);
   const primaryAltitude=rayAltitudes.get(target.id);
   assert.equal(rayAltitudes.get('second'),primaryAltitude+(changeWeather?1:0));
   assert.equal(rayAltitudes.get('third'),rayAltitudes.get('second'));
  }
 }finally{globalThis.AstroNotesAtmosphere=oldAtmosphere;}
});
test('a point whose line to the target top is blocked or unconfirmed is ruled out before any event search',async()=>{
 const seen=[],heights=status=>({trace:async(o,ray)=>{seen.push(ray);return {status,reason:status==='unknown'?'building-height-unknown':null};}});
 const blocked=await createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:heights('blocked'),yieldTask:async()=>{}}).evaluate(plan,point,{});
 assert.equal(blocked.status,'model-blocked');assert.equal(blocked.reason,'target-line-blocked');assert.equal(seen.length,1);assert.equal(seen[0].endpoint.elevation,110);assert.equal(seen[0].targetKey,target.id);
 const unknown=await createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:heights('unknown'),yieldTask:async()=>{}}).evaluate(plan,point,{});
 assert.equal(unknown.status,'unverified');assert.equal(unknown.heightUnknown,true);
 // A composition may move the observer over its surface, so its events are still searched.
 const moved=await createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:heights('blocked'),yieldTask:async()=>{}}).evaluate({...plan,strict:true},point,{});
 assert.notEqual(moved.reason,'target-line-blocked');
});
// 2026-11-13 ユーザー選択「名前のある部分が1つも見えない地点は外す」: 新宿御苑から東京タワーはビルでアンテナしか出ない。
test('a place whose buildings in front hide every named part below the tip is no candidate; the tip-only target keeps the tip rule',async()=>{
 const named={...target,parts:[{id:'tip',name:'先端',m:110},{id:'legacy-level',name:'名前のある部位',m:80}]},p={...plan,target:named};
 const heights=toM=>({trace:async()=>({status:'clear',heights:'plateau'}),skyline:async()=>({status:'ok',toM,distanceM:500,topM:60,complete:true})});
 const make=toM=>createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:heights(toM),yieldTask:async()=>{}});
 const hidden=await make(90).evaluate(p,point,{});assert.equal(hidden.status,'model-blocked');assert.equal(hidden.reason,'target-parts-hidden');
 const seen=await make(70).evaluate(p,point,{});assert(seen.recommend);assert.equal(seen.visibility.target.buildings.skyline.toM,70);
 // A composition skips the early check; the event's own line rules the place out the same way.
 assert.equal((await make(90).evaluate({...p,strict:true},point,{})).recommend,false);
 assert((await make(90).evaluate(plan,point,{})).recommend,'先端しか名前のない対象は先端まで線が通れば候補');
});
// 2026-11-13 木の高さ（樹高地図）: 新宿御苑の園内の木が判定に入っていなかった。
test('trees on the line rule a place out like buildings; unread trees leave the old judgement and say so',async()=>{
 const named={...target,parts:[{id:'tip',name:'先端',m:110},{id:'legacy-level',name:'名前のある部位',m:80}]},p={...plan,target:named};
 const skipped=[],heights={trace:async(o,ray,opt)=>{skipped.push(!!opt?.skipTrees);return {status:'clear',heights:'plateau'};},skyline:async()=>({status:'ok',toM:20,complete:true})};
 const make=trees=>createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights,trees,yieldTask:async()=>{}});
 const blocked=await make({sight:async()=>({status:'blocked',hit:{distanceM:120,topM:75,crownM:25,rayM:60}})}).evaluate(p,point,{});
 assert.equal(blocked.status,'model-blocked');assert.equal(blocked.reason,'target-line-trees');
 const hidden=await make({sight:async(o,ray)=>({status:'clear',skyline:ray.endpoint?{toM:95,distanceM:200}:null})}).evaluate(p,point,{});
 assert.equal(hidden.status,'model-blocked');assert.equal(hidden.reason,'target-parts-hidden');
 skipped.length=0;const clear=await make({sight:async()=>({status:'clear',skyline:null})}).evaluate(p,point,{});
 assert(clear.recommend);assert.equal(clear.quality.trees,'checked');assert(skipped.length&&skipped.every(Boolean),'樹高を読めた線ではOSMの木を重ねない');
 skipped.length=0;const unread=await make({sight:async()=>({status:'unread',reason:'canopy-unavailable'})}).evaluate(p,point,{});
 assert(unread.recommend);assert.equal(unread.quality.trees,'unread');assert(skipped.includes(false),'読めないときはOSMの木で判定し直す');
 // 天体への線（端点なし）も木で遮られる
 const sky=await make({sight:async(o,ray)=>ray.endpoint?{status:'clear',skyline:null}:{status:'blocked',hit:{distanceM:40}}}).evaluate({...p,strict:true},point,{});
 assert.equal(sky.recommend,false);
});
test('a valid absolute or AGL standing height does not depend on the deprecated surfaceHeightM alias',async()=>{
 const model=createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:openHeights,yieldTask:async()=>{}}),p={...point};delete p.surfaceHeightM;
 const r=await model.evaluate(plan,p,{});assert(r.recommend);assert.equal(r.assumedObserver.elevation,70);assert.equal(r.place.standAglM,21.5);
});
test('surface movement rechecks actual areas, drops the old park label and refuses private, water, unknown roof/building or unfetched positions',()=>{
 const area=(id,w,e,props={})=>({id,sourceId:'osm/'+id,tags:{},polygons:[[[[w,34.999],[e,34.999],[e,35.001],[w,35.001],[w,34.999]]]],...props});
 const path={id:'way/path',sourceId:'osm/way/path',walking:true,tags:{highway:'footway'},name:'公園外へ続く歩道',polygons:[],lines:[[[139,35],[139.01,35]]]},park=area('way/park',138.999,139.004,{kind:'park',name:'元の公園'});
 const data={features:[path,park,area('way/private',139.006,139.007,{tags:{access:'private'}}),area('way/water',139.008,139.009,{water:true}),area('way/building',139.0095,139.011,{building:true}),area('way/roof',139.0051,139.0054,{kind:'park',tags:{location:'roof',level:'7'}})],coverage:{fetchedRegions:[{bbox:[138.99,34.99,139.02,35.01]}]}};
 const seed={...point,sourceId:path.sourceId,polygonId:path.id,nonTerrainStructure:false,sourceEvidence:{kind:'osm-mapped-walking-surface'},name:'元の公園',placeKind:'park'};
 const at=longitude=>standingMetadata({latitude:35,longitude},data,seed);
 assert.equal(at(139.002).placeKind,'park');const moved=at(139.005);assert.equal(moved.placeKind,'road');assert.equal(moved.name,'公園外へ続く歩道');assert.equal(moved.sourceEvidence.resolvedPositionAreaChecked,true);
 for(const lon of [139.0065,139.0085,139.0098,139.0052,139.03])assert.equal(at(lon),false);
});
test('standing metadata keeps a mapped park named 川テラス and reclassifies the path outside it',()=>{
 const path={id:'way/path',sourceId:'osm/way/path',walking:true,tags:{highway:'footway'},name:'公園外の歩道',polygons:[],lines:[[[139,35],[139.01,35]]]};
 const park={id:'way/park',sourceId:'osm/way/park',kind:'park',name:'川テラス',tags:{leisure:'park'},polygons:[[[[138.999,34.999],[139.004,34.999],[139.004,35.001],[138.999,35.001],[138.999,34.999]]]]};
 const data={features:[path,park],coverage:{fetchedRegions:[{bbox:[138.99,34.99,139.02,35.01]}]}},seed={...point,sourceId:path.sourceId,polygonId:path.id,placeKind:'park',name:park.name,sourceEvidence:{kind:'osm-mapped-walking-surface'}};
 const within=standingMetadata({latitude:35,longitude:139.002},data,seed),outside=standingMetadata({latitude:35,longitude:139.005},data,seed);
 assert.equal(within.placeKind,'park');assert.equal(within.name,park.name);assert.equal(within.placeId,park.sourceId);
 assert.equal(outside.placeKind,'road');assert.equal(outside.name,path.name);assert.equal(outside.placeId,path.sourceId);
 assert.equal(within.sourceEvidence.resolvedPositionAreaChecked,true);assert.equal(outside.sourceEvidence.resolvedPositionAreaChecked,true);
});

test('an unknown whole-target outline is never certified: neither its framing nor the line past it',async()=>{
 // Without the outline, rays beside the target cannot be told from rays through it, so the line stays unconfirmed.
 const model=createGeneric({align,bodies,geo:G,terrain:openTerrain,heights:openHeights,yieldTask:async()=>{}}),lens={mode:'evaluate',sensorWidth:36,sensorHeight:24,focal:200,targetExtent:'whole'};
 const r=await model.evaluate({...plan,lens},point,{});assert.equal(r.recommend,false);assert.equal(r.status,'unverified');
 const required=await model.evaluate({...plan,lens:{...lens,mode:'required'}},point,{});assert(!required.recommend);
});

test('returning to a date retires its cancelled in-flight owner without losing active same-key protection',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{
  let oldCurrent=true,release,entered;const started=new Promise(r=>entered=r);let loads=0;
  const provider={load:async()=>{if(++loads===1){entered();await new Promise(r=>release=r);}return {points:[point],coverage:{nextCursor:null}};}};
  const engine=createGenericSearch({provider,bodies,evaluate:async()=>({recommend:true,id:'new-owner',place:point,event:{at:0}}),yieldTask:async()=>{}});
  const old=engine.search(plan,{isCurrent:()=>oldCurrent});await started;
  const concurrent=await engine.search(plan);assert.equal(concurrent.reason,'busy');assert.equal(loads,1);
  oldCurrent=false;const replacement=await engine.search(plan);assert.equal(replacement.rows.length,1);assert.equal(loads,2);
  release();assert((await old).cancelled);const cached=await engine.search(plan);assert.equal(cached.rows.length,1);assert(cached.cached);
 }finally{C.inverseSeeds=original;}
});

test('unspecified camera display geometry does not invalidate a search; an evaluated camera still does',()=>{
 const a={...plan,lens:{mode:'unspecified',focal:50,aspect:1,pan:[0,0]}},b={...plan,lens:{mode:'unspecified',focal:300,aspect:1.111,pan:[.2,0]}};
 assert.equal(requestKey(a),requestKey(b));assert.notEqual(requestKey({...a,lens:{...a.lens,mode:'evaluate'}}),requestKey({...b,lens:{...b.lens,mode:'evaluate'}}));
});
test('completed candidate batches can be restored without IO, while incomplete jobs and another request cannot',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{let loads=0;const engine=createGenericSearch({provider:{load:async()=>{loads++;return {points:[point],coverage:{nextCursor:null}};}},bodies,evaluate:async()=>({recommend:true,id:'saved',place:point,event:{at:0}}),yieldTask:async()=>{}});
  assert.equal(engine.cached(plan),null);await engine.search(plan);const restored=engine.cached(plan);assert.equal(restored.rows[0].id,'saved');assert.equal(loads,1);assert.equal(engine.cached({...plan,owner:'another'}),null);
  restored.rows.pop();assert.equal(engine.cached(plan).rows.length,1);engine.clear();assert.equal(engine.cached(plan),null);
 }finally{C.inverseSeeds=original;}
});


test('resuming a cancelled continuation preserves completed rows and pending work without restarting its provider cursor',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{
  let loads=0,active=true,release,entered,hold=true;const started=new Promise(r=>entered=r);
  const points=[0,1,2].map(i=>({...point,id:'c'+i,surfaceId:'c'+i,longitude:point.longitude+i*.0001}));
  const engine=createGenericSearch({maxPointsPerBatch:1,provider:{load:async()=>{loads++;return {points,coverage:{nextCursor:7}};}},bodies,yieldTask:async()=>{},evaluate:async(p,q)=>{
   if(q.id==='c2'&&hold){hold=false;entered();await new Promise(r=>release=r);}return {recommend:true,id:q.id,place:q,event:{at:0}};
  }});
  await engine.search(plan);const completed=await engine.search(plan,{more:true});assert.deepEqual(completed.rows.map(r=>r.id),['c0','c1']);
  const old=engine.search(plan,{more:true,isCurrent:()=>active});await started;active=false;
  assert.deepEqual(engine.cached(plan).rows.map(r=>r.id),['c0','c1']);
  const resumed=await engine.search(plan,{more:true});assert.deepEqual(resumed.rows.map(r=>r.id),['c0','c1','c2']);assert.equal(loads,1);assert.equal(resumed.coverage.nextCursor,7);assert.equal(resumed.counts.checked,3);
  release();assert((await old).cancelled);assert.deepEqual(engine.cached(plan).rows.map(r=>r.id),['c0','c1','c2']);
 }finally{C.inverseSeeds=original;}
});


test('cancellation while surveyed locations are pending cannot advance past an uncommitted provider page',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{
  const cursors=[];let active=true,entered,release,hold=true;const started=new Promise(r=>entered=r);
  const provider={load:async(p,{cursor})=>{cursors.push(cursor);return {points:[{...point,id:'page'+cursor}],coverage:{nextCursor:cursor===0?7:null}};},
   surveyed:async()=>{if(hold){hold=false;entered();await new Promise(r=>release=r);}return [];}};
  const engine=createGenericSearch({provider,bodies,yieldTask:async()=>{},evaluate:async(p,q)=>({recommend:true,id:q.id,place:q,event:{at:0}})});
  const old=engine.search(plan,{isCurrent:()=>active});await started;active=false;
  const resumed=await engine.search(plan,{more:true});assert.deepEqual(cursors,[0,0]);assert.deepEqual(resumed.rows.map(r=>r.id),['page0']);assert.equal(resumed.coverage.nextCursor,7);assert.equal(resumed.coverage.loaded.length,1);
  release();assert((await old).cancelled);assert.deepEqual(engine.cached(plan).rows.map(r=>r.id),['page0']);
 }finally{C.inverseSeeds=original;}
});

test('rechecking the same request reloads places while preserving its completed cache until a new result, including zero rows, completes',async()=>{
 const original=C.inverseSeeds;let inverses=0;C.inverseSeeds=async()=>{inverses++;return {seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true};};
 try{
  let loads=0,empty=false;const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points:empty?(loads++,[]):[{...point,id:'generation-'+(++loads)}],coverage:{nextCursor:null}})},evaluate:async(p,q)=>({recommend:true,id:q.id,place:q,event:{at:0}})});
  const first=await engine.search(plan);assert.equal(first.canContinue,false);assert.equal(first.rows[0].id,'generation-1');
  assert.equal(engine.restart(plan),true);assert.deepEqual(engine.cached(plan).rows,first.rows);assert.equal(loads,1);
  const second=await engine.search(plan);assert.equal(loads,2);assert.equal(inverses,1);assert.equal(second.requestKey,first.requestKey);assert.deepEqual(second.rows.map(r=>r.id),['generation-2']);assert.equal(second.counts.checked,1);assert.deepEqual(engine.cached(plan).rows,second.rows);
  empty=true;assert.equal(engine.restart(plan),true);assert.deepEqual(engine.cached(plan).rows,second.rows);
  const none=await engine.search(plan);assert.equal(loads,3);assert.deepEqual(none.rows,[]);assert.equal(none.canContinue,false);assert.deepEqual(engine.cached(plan).rows,[]);assert.equal(engine.cached(plan).counts.checked,0);
 }finally{C.inverseSeeds=original;}
});

test('provider and evaluation failures during a recheck retain the last completed result and permit another recheck',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{
  let failure=null,loads=0;const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>{loads++;if(failure==='provider')throw Error('provider offline');return {points:[{...point,id:'generation-'+loads}],coverage:{nextCursor:null}};}},evaluate:async(p,q)=>{if(failure==='evaluate')throw Error('evaluation unavailable');return {recommend:true,id:q.id,place:q,event:{at:0}};}});
  const completed=await engine.search(plan);
  for(const stage of ['provider','evaluate']){
   failure=stage;assert.equal(engine.restart(plan),true);await assert.rejects(engine.search(plan),stage==='provider'?/provider offline/:/evaluation unavailable/);assert.deepEqual(engine.cached(plan).rows,completed.rows);assert.equal(engine.cached(plan).counts.checked,1);
  }
  failure=null;assert.equal(engine.restart(plan),true);const recovered=await engine.search(plan);assert.equal(loads,4);assert.deepEqual(recovered.rows.map(r=>r.id),['generation-4']);assert.deepEqual(engine.cached(plan).rows,recovered.rows);
 }finally{C.inverseSeeds=original;}
});

test('an active recheck cannot restart, and a cancelled old recheck cannot release a newer job lock or overwrite its cache', {timeout:5000}, async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};},oldEntered=deferred(),newEntered=deferred(),oldGate=deferred(),newGate=deferred();
 try{
  let loads=0;const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>{const generation=++loads;if(generation===2){oldEntered.resolve();await oldGate.promise;}if(generation===3){newEntered.resolve();await newGate.promise;}return {points:[{...point,id:'generation-'+generation}],coverage:{nextCursor:null}};}},evaluate:async(p,q)=>({recommend:true,id:q.id,place:q,event:{at:0}})});
  const completed=await engine.search(plan);assert.equal(engine.restart(plan),true);
  const oldController=new AbortController(),old=engine.search(plan,{signal:oldController.signal});await oldEntered.promise;
  assert.equal(engine.restart(plan),false);assert.equal((await engine.search(plan)).reason,'busy');assert.equal(loads,2);assert.deepEqual(engine.cached(plan).rows,completed.rows);
  oldController.abort();assert.equal(engine.restart(plan),true);assert.deepEqual(engine.cached(plan).rows,completed.rows);
  const replacement=engine.search(plan);await newEntered.promise;
  oldGate.resolve();assert.equal((await old).cancelled,true);assert.deepEqual(engine.cached(plan).rows,completed.rows);
  assert.equal(engine.restart(plan),false);assert.equal((await engine.search(plan)).reason,'busy');assert.equal(loads,3);
  newGate.resolve();const result=await replacement;assert.deepEqual(result.rows.map(r=>r.id),['generation-3']);assert.equal(result.counts.checked,1);assert.deepEqual(engine.cached(plan).rows,result.rows);
 }finally{oldGate.resolve();newGate.resolve();C.inverseSeeds=original;}
});
test('one search drains multiple provider pages and small evaluation batches, without retrying a failed tile',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300}],partial:true});
 try{
  const loads=[],checked=[],provider={load:async(_,o)=>{
   assert.equal(o.retryFailed,false);loads.push(o.cursor);
   return {points:[{...point,latitude:35+.001*o.cursor},{...point,latitude:35+.001*(o.cursor+1)}],coverage:{nextCursor:o.cursor===0?2:null,failedRegions:o.cursor===0?[{id:'tile-missing'}]:[]}};
  }};
  const engine=createGenericSearch({provider,bodies,maxPointsPerBatch:1,evaluate:async(_,pt)=>{checked.push(pt.latitude);return {recommend:true,id:String(pt.latitude),place:pt,event:{at:0}};}});
  const result=await engine.searchAll(plan);assert.equal(result.canContinue,false);assert.deepEqual(loads,[0,2]);assert.equal(checked.length,4);assert.equal(result.rows.length,4);assert.equal(result.coverage.loaded[0].failedRegions[0].id,'tile-missing');
 }finally{C.inverseSeeds=original;}
});

test('the first verified place is published and can be kept before the batch finishes',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[],partial:true});
 try{
  const points=[{...point,latitude:35},{...point,latitude:35.001}];
  const checked=[],firstPages=[];
  const controller=new AbortController();
  const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async(_plan,{pointKinds})=>{
   assert.deepEqual([...pointKinds],['viewpoint','plaza','park','riverbank']);
   return {points,coverage:{nextCursor:null}};
  }},evaluate:async(_plan,place)=>{
   checked.push(place.latitude);return {id:String(place.latitude),place,event:{at:0},recommend:true};
  }});
  const interrupted=await engine.searchAll(plan,{signal:controller.signal,onPage:page=>{
   firstPages.push(page.rows.map(row=>row.id));
   assert.deepEqual(checked,[35]);
   controller.abort();
  }});
  assert.equal(interrupted.cancelled,true);
  assert.deepEqual(firstPages,[['35']]);
  const cached=engine.cached(plan);
  assert.deepEqual(cached.rows.map(row=>row.id),['35']);
  assert.equal(cached.coverage.pendingPoints,1);
  const finished=await engine.searchAll(plan,{more:true});
  assert.deepEqual(finished.rows.map(row=>row.id),['35','35.001']);
  assert.deepEqual(checked,[35,35.001]);
 }finally{C.inverseSeeds=original;}
});

test('a set lens does not require the whole target: a near tall view (the sun on the gain tower) keeps the body in frame',()=>{
 globalThis.AstroNotesTowerModels??=require('./astronotes-tower-models.js');
 const B=require('./astronotes-bodies.js'),target=A.targetById('skytree');
 const lens={mode:'evaluate',focal:130.2,sensorWidth:36,sensorHeight:24,portrait:false,crop:1,viewModel:'scene',aspect:1.11,pan:[0,0],targetExtent:'whole'};
 const check=(obs,at,extent)=>{const st=B.state('sun',at,{...obs,elevation:obs.elevation+obs.eyeM}),g=A.geometryFrom(obs,target,{eyeM:obs.eyeM});return lensCheck({target,body:'sun',lens:{...lens,targetExtent:extent}},obs,st,g,A);};
 // About 4 km west of the tower near its sunset line (the tower is about 9 deg tall); about 8.5 km (Shibamata, 4.2 deg).
 const near={latitude:35.7311009,longitude:139.85286,elevation:0.37,eyeM:1.5},far={latitude:35.745342,longitude:139.893711,elevation:9.7,eyeM:1.5};
 const at=Date.parse('2026-11-20T16:05:00+09:00');
 assert.equal(check(near,at,'whole').fits,false);
 const o=check(near,at,'overlap');assert.equal(o.fits,true);assert.equal(o.overflow,true);assert.equal(o.status,'fits');
 assert(Math.abs(o.axis.altitude-B.state('sun',at,{...near,elevation:near.elevation+near.eyeM}).apparentAltitude)<1e-9,'aimed at the body');
 // Where the whole target fits, the usual frame (axis on the target extent) is kept, as before.
 const w=check(far,at,'whole'),f=check(far,at,'overlap');assert.equal(w.fits,true);assert.equal(f.overflow,false);assert.deepEqual(f.axis,w.axis);
});

// 2026-11-14 ユーザー「調査済み159地点をアプリに組み込み、新しい撮影地点にも出してもいい」: 調査で対象が見えると確かめた場所。
test('a surveyed place stands on its survey for the line to its target: buildings cannot rule it out, another target still can',async()=>{
 const seen=[],heights=status=>({trace:async(o,ray)=>{seen.push(ray);return {status,reason:null};}}),model=()=>createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:heights('blocked'),yieldTask:async()=>{}});
 const known=await model().evaluate(plan,{...point,surveyedTargets:[target.id]},{});
 assert.equal(known.recommend,true);assert.equal(seen.length,0,'no building is asked on a surveyed line');assert.equal(known.quality.surveyed,true);assert.equal(known.quality.hiddenBelow,null);assert.equal(known.visibility.surveyed,true);
 assert.equal(known.quality.composition,null,'nothing the data was not asked is said of a surveyed place');assert.equal(known.quality.trees,'surveyed');
 const other=await model().evaluate(plan,{...point,surveyedTargets:['another-target']},{});
 assert.equal(other.status,'model-blocked');assert.equal(other.reason,'target-line-blocked');
});
test('surveyed places are checked wherever the regions lie, and the visibility map does not drop them',async()=>{
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300,priority:0}],partial:true});
 try{const far={...point,placeKind:'viewpoint',latitude:36.56,longitude:139.19,surfaceId:'surveyed/x',surveyedTargets:[plan.target.id]},near={...point,placeKind:'park',latitude:35};
  const provider={load:async()=>({points:[near],coverage:{nextCursor:null}}),surveyed:async p=>p.target.id===plan.target.id?[far]:[]},checked=[];
  const prefilter={regions:async(p,regions)=>({regions,context:{}}),point:()=>false};
  const engine=createGenericSearch({provider,bodies,prefilter,evaluate:async(p,pt)=>{checked.push(pt.latitude);return {recommend:true,id:String(pt.latitude),place:pt,event:{at:Date.parse('2026-11-05T12:00:00+09:00')}};},yieldTask:async()=>{}});
  const page=await engine.searchAll({...plan,timeSpec:{kind:'day',at:Date.parse('2026-11-05T12:00:00+09:00'),timezone:'Asia/Tokyo'}});
  assert.deepEqual(checked,[36.56],'the surveyed place is checked; the map drops the other');assert.equal(page.counts.mapPoints,1);
 }finally{C.inverseSeeds=original;}
});
test('a surveyed room high above its ground is evaluated at that height, not refused for an unknown floor',async()=>{
 const createProvider=require('./src/features/candidates/place-provider.js'),data={places:[{id:'room',name:'調べた展望室',latitude:point.latitude,longitude:point.longitude,groundM:point.groundM??20,eyeM:120,shape:'point',targets:[target.id]}]};
 const [room]=await createProvider({terrain:{at:async()=>20},loadSurveyed:async()=>data}).surveyed({target});
 const r=await createGeneric({align:outlined,bodies,geo:G,terrain:openTerrain,heights:{trace:async()=>({status:'blocked'})},yieldTask:async()=>{}}).evaluate(plan,room,{});
 assert.notEqual(r.reason,'standing-height-unknown');assert.notEqual(r.reason,'target-line-blocked');
 if(r.recommend){assert.equal(r.place.standAglM,120);assert.equal(r.quality.surveyed,true);}
});
test('a terrain budget can be widened for one place and falls back to its own on the next reset',async()=>{
 let calls=0;const t=createLive({geo:G,maxTiles:1,fetchImpl:async()=>{calls++;return {ok:true,text:async()=>dem(5)};}}),far=i=>({latitude:35+i*.2,longitude:139});
 await t.sample(far(0));assert.equal((await t.sample(far(1))).height,null,'the second tile is over the budget');const before=calls;
 t.resetBudget(3);for(const i of [2,3,4])await t.sample(far(i));assert.equal(calls-before,3,'three tiles under the widened budget');
 t.resetBudget();await t.sample(far(5));const after=calls;await t.sample(far(6));assert.equal(calls,after,'back to one tile');
});
test('ground read without a wait keeps its place in the budget, and room for one more place takes nothing from the others',async()=>{
 const far=i=>({latitude:35+i*.2,longitude:139}),make=()=>createLive({geo:G,maxTiles:1,maxCachedTiles:1,fetchImpl:async()=>({ok:true,text:async()=>dem(5)})});
 for(const read of ['sample','sampleNow']){const t=make();await t.sample(far(0));t.resetBudget();await t[read](far(0));await t.sample(far(1));
  assert.equal((await t.sample(far(0))).height,5,read+': an evicted tile this job has read is read again');}
 const t=make();await t.sample(far(0));assert.equal((await t.sample(far(1))).height,null);t.allow();
 assert.equal((await t.sample(far(1))).height,5);assert.equal((await t.sample(far(2))).height,null,'one place more, not a fresh start');
 assert.equal((await t.sample(far(0))).height,5,'what was read stays readable');
});
test('a short upper celestial ray can finish before a longer ray exhausts the budget, without certifying unfinished rays',async()=>{
 const obs={...solution().observer,surveyedTargets:[target.id]},unknown={status:'unknown',partial:true,reason:'terrain-budget'};
 const check=async first=>{
  let remaining=1;
  const terrain={trace:async(o,r)=>{
   if(r.endpoint)return {status:'model-clear'};
   const cost=r.altitude>10.2?1:2;
   if(cost>remaining){remaining=0;return {...unknown};}remaining-=cost;
   return first==='blocked'?{status:'blocked',hit:{distanceM:1000}}:first==='unknown'?{...unknown}:{status:'model-clear'};
  }};
  return createGeneric({align:clearOutline,bodies,geo:G,terrain,yieldTask:async()=>{}}).visibility(plan,{...solution(),observer:obs});
 };
 const clear=await check('clear');assert.equal(clear.status,'model-clear');assert.equal(clear.visibleSamples,1);assert.equal(clear.unknownSamples,8);assert.equal(clear.totalSamples,9);
 assert(clear.rays.filter(r=>r.status==='unknown').every(r=>r.terrain.reason==='terrain-budget'&&r.terrain.partial));
 for(const first of ['blocked','unknown']){const r=await check(first);assert.equal(r.status,'unknown','an unfinished disc is neither confirmed clear nor fully blocked');assert.equal(r.visibleSamples,0);assert.equal(r.unknownSamples,first==='blocked'?8:9);}
});
test('celestial sampling preserves all nine ray positions and outcomes when the terrain budget is sufficient',async()=>{
 const seen=[],terrain={trace:async(o,r)=>{
  if(r.endpoint)return {status:'model-clear'};
  seen.push(r);return r.altitude>10.01?{status:'model-clear'}:r.altitude<9.99?{status:'blocked',hit:{distanceM:1000}}:{status:'unknown',reason:'missing-dem'};
 }};
 const r=await createGeneric({align:clearOutline,bodies,geo:G,terrain,heights:openHeights,yieldTask:async()=>{}}).visibility(plan,solution());
 assert.equal(r.status,'model-clear');assert.equal(r.totalSamples,9);assert.equal(r.visibleSamples,3);assert.equal(r.unknownSamples,3);assert.equal(r.rays.filter(r=>r.status==='blocked').length,3);
 assert.deepEqual(seen.map(r=>[Math.sign(r.azimuth),Math.sign(r.altitude-10)].join('/')).sort(),['-1/-1','-1/0','-1/1','0/-1','0/0','0/1','1/-1','1/0','1/1'].sort());
 const star=await createGeneric({align:clearOutline,bodies,geo:G,terrain:clearTerrain,heights:openHeights,yieldTask:async()=>{}}).visibility({...plan,body:'sirius'},solution());
 assert.equal(star.totalSamples,1);assert.equal(star.visibleSamples,1);
});

test('one point reuses only confirmed identical endpoint reads, keeping sky rays and later points separate',async()=>{
 const counts={terrain:0,buildings:0,skyline:0,trees:0,sky:0},fixtureTarget={...target,groundM:0},distance=G.inverse(point.latitude,point.longitude,target.latitude,target.longitude).km;
 const fixtureAlign={...outlined,geometryFrom:()=>({...align.geometryFrom(),distanceKm:distance})};
 const terrain={at:async()=>50,trace:async(o,r)=>{if(r.endpoint)counts.terrain++;else counts.sky++;return {status:'model-clear',checked:1,missing:0};}};
 const heights={trace:async(o,r)=>{if(r.endpoint)counts.buildings++;return {status:'clear',heights:'plateau'};},skyline:async()=>{counts.skyline++;return {status:'ok',toM:0,complete:true};}};
 const trees={sight:async(o,r)=>{if(r.endpoint)counts.trees++;return {status:'clear',skyline:null};}};
 const model=createGeneric({align:fixtureAlign,bodies,geo:G,terrain,heights,trees,yieldTask:async()=>{}}),p={...plan,target:fixtureTarget};
 const first=await model.evaluate(p,point,{});assert(first.recommend);
 assert.deepEqual(counts,{terrain:1,buildings:1,skyline:1,trees:2,sky:8},'identical endpoint readers are shared; trees retain the different foot-height scope and all sky samples remain');
 await model.evaluate(p,point,{});
 assert.deepEqual(counts,{terrain:2,buildings:2,skyline:2,trees:3,sky:8},'a new evaluation has its own precheck lifetime; the existing event cache is independent');
});

test('endpoint reuse does not cross a different part, unknown data, weather change, or model replacement',async()=>{
 const oldAir=globalThis.AstroNotesAtmosphere,oldModels=globalThis.AstroNotesCityModels;
 try{
  for(const change of ['part','unknown-terrain','incomplete-skyline','weather','model']){
   let weather=0,terrainCalls=0,buildingCalls=0,skylineCalls=0;
   globalThis.AstroNotesAtmosphere={targetK:()=>7/6,dataKey:()=>String(weather)};globalThis.AstroNotesCityModels={[target.id]:{revision:0}};
   const fixtureTarget={...target,groundM:0},distance=G.inverse(point.latitude,point.longitude,target.latitude,target.longitude).km;
   const fixtureAlign={...outlined,geometryFrom:()=>({...align.geometryFrom(),distanceKm:distance,topM:change==='part'?90:110})};
   const terrain={at:async()=>50,trace:async(o,r)=>{
    if(r.endpoint&&++terrainCalls===1&&change==='unknown-terrain')return {status:'unknown',missing:1};
    return {status:'model-clear',checked:1,missing:0};
   }};
   const heights={trace:async(o,r)=>{if(r.endpoint)buildingCalls++;return {status:'clear'};},skyline:async()=>{skylineCalls++;return {status:'ok',toM:0,complete:change!=='incomplete-skyline'};}};
   const changedBodies={...bodies,ensure:async()=>{if(change==='weather')weather++;if(change==='model')globalThis.AstroNotesCityModels[target.id]={revision:1};}};
   const model=createGeneric({align:fixtureAlign,bodies:changedBodies,geo:G,terrain,heights,yieldTask:async()=>{}});
   await model.evaluate({...plan,target:fixtureTarget},point,{});
   if(change!=='incomplete-skyline')assert.equal(terrainCalls,2,change+' must trace the target again');
   if(['part','weather','model'].includes(change))assert.equal(buildingCalls,2,change+' must read buildings again');
   if(change==='incomplete-skyline')assert.equal(skylineCalls,2,'an incomplete skyline is retryable');
  }
 }finally{globalThis.AstroNotesAtmosphere=oldAir;globalThis.AstroNotesCityModels=oldModels;}
});

test('archived terrain keeps each supplied altitude while partial and unknown archives share only the native endpoint fallback',async()=>{
 const fixtureTarget={...target,groundM:0},distance=G.inverse(point.latitude,point.longitude,target.latitude,target.longitude).km;
 const fixtureAlign={...outlined,geometryFrom:()=>({...align.geometryFrom(),distanceKm:distance})};
 for(const mode of ['complete','partial','unknown','blocked']){
  const angles=[];let nativeEndpoints=0;
  const terrain={at:async()=>50,trace:async(o,r)=>{if(r.endpoint)nativeEndpoints++;return {status:'model-clear',checked:1,missing:0,minMarginM:99};}};
  const staticTerrain={trace:(o,r)=>{
   if(r.endpoint)angles.push(r.altitude);
   // The archive port's margin/hit contract depends on altitude, unlike the
   // native endpoint port. Even a complete earlier read is not interchangeable.
   const hit=mode==='blocked'&&r.endpoint&&r.altitude===10?{distanceM:200,terrainM:80,rayM:79}:null;
   return {checked:mode==='unknown'?0:1,missing:mode==='partial'?1:0,hit,minMarginM:r.altitude};
  }};
  const model=createGeneric({align:fixtureAlign,bodies,geo:G,terrain,staticTerrain,heights:openHeights,yieldTask:async()=>{}});
  const result=await model.evaluate({...plan,target:fixtureTarget},point,{});
  // The archive line follows the target top's actual slope (2026-12 trial fix), not the horizon.
  assert.equal(angles.length,2,mode+' must evaluate both supplied altitudes');assert(angles[0]>0&&angles[0]<10,mode+' uses the target slope');assert.equal(angles[1],10);
  assert.equal(nativeEndpoints,['partial','unknown'].includes(mode)?1:0,mode+' retains native-only endpoint reuse');
  if(mode==='blocked')assert.equal(result.recommend,false,'a later archive hit cannot reuse the earlier clear ray');
  else {assert(result.recommend);assert.equal(result.visibility.target.terrain.minMarginM,mode==='complete'?10:99);}
 }
});

// Foreground recommendation rounds retain the exhaustive engine's exact point
// evaluation; only scheduling and the user-action boundary change.
async function recommendedFixture(run){
 const original=C.inverseSeeds;C.inverseSeeds=async()=>({seeds:[{latitude:35,longitude:139,radiusM:300}],partial:true});
 try{return await run();}finally{C.inverseSeeds=original;}
}
const recommendedPoints=n=>Array.from({length:n},(_,i)=>({...point,id:'r'+i,surfaceId:'r'+i,latitude:35+i*.001}));
const recommendedRow=q=>({recommend:true,id:q.id,place:q,event:{at:0}});
test('recommended rounds count new distinct places, publish after a recorded first row and resume for additional choices',()=>recommendedFixture(async()=>{
 const points=recommendedPoints(20),seen=[],pages=[];
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{seen.push(q.id);return {...recommendedRow(q),area:q.id==='r1'?'r0':q.id,recorded:q.id==='r0'};}});
 const countPlaces=rows=>new Set(rows.filter(r=>!r.recorded).map(r=>r.area)).size;
 const first=await engine.searchRecommended(plan,{countPlaces,targetPlaces:8,onPage:p=>pages.push(p.rows.map(r=>r.id))});
 assert.equal(first.pauseReason,'enough-places');assert.equal(countPlaces(first.rows),8);assert.equal(first.counts.checked,9);
 assert.deepEqual(pages[0],['r0']);assert.deepEqual(pages[1],['r0','r1'],'a hidden raw first result cannot suppress the next publish');
 assert(engine.cached(plan).paused);assert.equal(first.coverage.pendingPoints,11);
 const next=await engine.searchRecommended(plan,{more:true,countPlaces,targetPlaces:8});
 assert.equal(countPlaces(next.rows),16);assert.equal(next.counts.checked,17);assert.equal(next.pauseReason,'enough-places');
 const last=await engine.searchRecommended(plan,{more:true,countPlaces,targetPlaces:8});
 assert.equal(last.canContinue,false);assert.equal(last.counts.checked,20);assert.equal(new Set(seen).size,20);assert.equal(seen.length,20);
}));
test('recommended safety deadline keeps an unevaluated point and reports a pause instead of a false empty completion',()=>recommendedFixture(async()=>{
 let now=0,slow=true;const evaluated=[],points=recommendedPoints(3);
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q,o,options)=>{
  evaluated.push(q.id);if(slow){now=13;slow=false;}return recommendedRow(q);
 }});
 const paused=await engine.searchRecommended(plan,{hardBudgetMs:12});assert.equal(paused.pauseReason,'time-budget');assert.equal(paused.cancelled,undefined);assert.equal(paused.rows.length,0);assert.equal(paused.counts.checked,0);assert.equal(paused.coverage.pendingPoints,3);
 const result=await engine.searchRecommended(plan,{more:true,hardBudgetMs:12});assert.equal(result.canContinue,false);
 assert.deepEqual(result.rows.map(r=>r.id),['r1','r2','r0']);assert.deepEqual(evaluated,['r0','r1','r2','r0']);
}));
test('recommended safety deadline detaches slow initial IO and caches a resumable preparation state',()=>recommendedFixture(async()=>{
 let release,first=true;const oldBody=bodies.ensure;
 const engine=createGenericSearch({bodies:{...bodies,ensure:()=>first?(first=false,new Promise(r=>release=r)):oldBody()},yieldTask:async()=>{},provider:{load:async()=>({points:recommendedPoints(1),coverage:{nextCursor:null}})},evaluate:async(p,q)=>recommendedRow(q)});
 const paused=await engine.searchRecommended(plan,{hardBudgetMs:15});assert.equal(paused.pauseReason,'time-budget');assert(engine.cached(plan).canContinue);assert.equal(paused.rows.length,0);
 const result=await engine.searchRecommended(plan,{more:true});assert.equal(result.rows.length,1);assert.equal(result.canContinue,false);
 release();await Promise.resolve();assert.equal(engine.cached(plan).rows.length,1);
}));
test('recommended late provider and evaluator responses cannot advance cursor, consume a point or overwrite the next round',()=>recommendedFixture(async()=>{
 for(const stage of ['provider','evaluate']){
  let release,oldCurrent,first=true;const cursors=[],points=recommendedPoints(2),evaluated=[];
  const hold=options=>new Promise(resolve=>{oldCurrent=options.isCurrent;release=resolve;});
  const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{cursors.push(o.cursor);if(stage==='provider'&&first){first=false;await hold(o);}return {points,coverage:{nextCursor:null}};}},evaluate:async(p,q,data,o)=>{
   evaluated.push(q.id);if(stage==='evaluate'&&first){first=false;await hold(o);}return recommendedRow(q);
  }});
  const paused=await engine.searchRecommended(plan,{hardBudgetMs:15});assert(paused.paused);assert.equal(paused.counts.checked,0);assert.equal(oldCurrent(),false);
  const done=await engine.searchRecommended(plan,{more:true});assert.equal(done.rows.length,2);assert.equal(done.counts.checked,2);
  release();await Promise.resolve();await Promise.resolve();assert.deepEqual(engine.cached(plan).rows,done.rows);assert.equal(engine.cached(plan).counts.checked,2);
  assert.deepEqual(cursors,stage==='provider'?[0,0]:[0]);assert.deepEqual(evaluated,stage==='provider'?['r0','r1']:['r0','r1','r0']);
 }
}));
test('recommended cancellation remains distinct from a deadline and point budget remains resumable',()=>recommendedFixture(async()=>{
 const points=recommendedPoints(5),controller=new AbortController();
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>recommendedRow(q)});
 const cancelled=await engine.searchRecommended(plan,{signal:controller.signal,onPage:()=>controller.abort()});assert(cancelled.cancelled);assert.equal(cancelled.paused,undefined);assert.equal(engine.cached(plan).rows.length,1);
 const limited=await engine.searchRecommended(plan,{more:true,maxEvaluations:2,targetPlaces:8});assert.equal(limited.pauseReason,'point-budget');assert.equal(limited.counts.checked,3);assert.equal(limited.coverage.pendingPoints,2);
 const done=await engine.searchRecommended(plan,{more:true});assert.equal(done.rows.length,5);assert.equal(done.canContinue,false);
}));
test('recommended known viewpoints precede map and OSM loading but still pass evaluation and new-place counting',()=>recommendedFixture(async()=>{
 const order=[],known={...recommendedPoints(1)[0],surveyedTargets:[plan.target.id]},engine=createGenericSearch({bodies,yieldTask:async()=>{},
  prefilter:{regions:async()=>{order.push('map');return null;}},provider:{surveyed:async()=>{order.push('known');return [known];},load:async()=>{order.push('places');return {points:[],coverage:{nextCursor:null}};}},
  evaluate:async(p,q)=>{order.push('evaluate');return recommendedRow(q);}});
 const first=await engine.searchRecommended(plan,{targetPlaces:1});assert.equal(first.pauseReason,'enough-places');assert.deepEqual(order,['known','evaluate']);
 const done=await engine.searchRecommended(plan,{more:true});assert.equal(done.canContinue,false);assert.deepEqual(order,['known','evaluate','map','places']);
}));
test('recommended surface diversity crosses provider pages without discarding seeds or using a different page geometry',()=>recommendedFixture(async()=>{
 const surface=(id,offset)=>({sourceId:id,surfaceId:id,surfaceAglM:0,eyeM:1.5,surfaceGeometry:{lines:[[[139+offset,35],[139+offset,35.01]]],polygons:[]}});
 const points=recommendedPoints(6).map((p,i)=>({...p,...surface(i<3?'a':'b',i<3?0:.01),id:'r'+i})),evaluated=[],loads=[];
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{loads.push(o.cursor);const page=o.cursor===0?0:1;return {points:points.slice(page*3,page*3+3),marker:page,coverage:{nextCursor:page===0?1:null}};}},evaluate:async(p,q,data)=>{evaluated.push([q.id,data.marker]);return recommendedRow(q);}});
 const first=await engine.searchRecommended(plan,{targetPlaces:2});assert.equal(first.pauseReason,'enough-places');assert.deepEqual(evaluated,[['r0',0],['r3',1]]);assert.equal(first.coverage.pendingPoints,4);
 const done=await engine.searchRecommended(plan,{more:true,targetPlaces:8});assert.equal(done.canContinue,false);assert.equal(done.counts.checked,6);assert.deepEqual(loads,[0,1]);assert.equal(new Set(evaluated.map(x=>x[0])).size,6);assert(evaluated.every(([id,page])=>page===(+id.slice(1)<3?0:1)));
}));
test('recommended source cooldown does not auto-wait and an exhausted zero-result search is not a paused quota',()=>recommendedFixture(async()=>{
 let load=0,now=0;const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points:[],coverage:++load===1?{nextCursor:1,retryAfterMs:60000}:{nextCursor:null}})},evaluate:async()=>{throw Error('unexpected');}});
 const wait=await engine.searchRecommended(plan);assert.equal(wait.pauseReason,'source-wait');assert.equal(load,1);assert.equal(wait.rows.length,0);
 const cooling=await engine.searchRecommended(plan,{more:true});assert.equal(cooling.pauseReason,'source-wait');assert.equal(load,1,'clicking early must not reissue cooling requests');now=60000;
 const done=await engine.searchRecommended(plan,{more:true});assert.equal(load,2);assert.equal(done.canContinue,false);assert.equal(done.paused,undefined);
}));

test('recommended deferred surface seeds stay bounded by the buffer plus one page and eventually all retain exact page data',()=>recommendedFixture(async()=>{
 const evaluated=[],pending=[],cursors=[];let serial=0;
 const shape={sourceId:'shared',surfaceId:'shared',surfaceAglM:0,eyeM:1.5,surfaceGeometry:{lines:[[[139,35],[139,36]]],polygons:[]}};
 const engine=createGenericSearch({bodies,maxDeferredPoints:4,yieldTask:async()=>{},provider:{load:async(p,o)=>{
  const page=o.cursor;cursors.push(page);return {marker:page,points:Array.from({length:3},()=>({...point,...shape,id:'d'+serial,latitude:35+(serial++)*.001})),coverage:{nextCursor:page<5?page+1:null}};
 }},evaluate:async(p,q,data)=>{evaluated.push([q.id,data.marker]);return {recommend:false,status:'no-overlap'};}});
 const result=await engine.searchRecommended(plan,{maxEvaluations:100,onPage:p=>pending.push(p.coverage.pendingPoints)});
 assert.equal(result.canContinue,false);assert.deepEqual(cursors,[0,1,2,3,4,5]);assert.equal(evaluated.length,18);assert.equal(new Set(evaluated.map(e=>e[0])).size,18);
 assert(evaluated.every(([id,page])=>Math.floor(+id.slice(1)/3)===page));assert(Math.max(...pending)<=6);
}));
test('recommended stalled empty provider returns promptly with its resumable cursor',()=>recommendedFixture(async()=>{
 let calls=0;const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>{calls++;return {points:[],coverage:{nextCursor:4}};}},evaluate:async()=>{throw Error('unexpected');}});
 const result=await engine.searchRecommended(plan);assert.equal(result.pauseReason,'source-stalled');assert(result.stalled);assert(result.canContinue);assert.equal(result.coverage.nextCursor,4);assert.equal(calls,2);
}));

test('recommended duplicate owner cannot reset an active batch or replace its cache with a paused result',()=>recommendedFixture(async()=>{
 let release,entered;const ready=new Promise(r=>entered=r),points=recommendedPoints(2);
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{if(q.id==='r1'){entered();await new Promise(r=>release=r);}return recommendedRow(q);}});
 const running=engine.searchAll(plan);await ready;const cached=engine.cached(plan);let resets=0;
 const duplicate=await engine.searchRecommended(plan,{onBatchStart:()=>resets++});assert.deepEqual(duplicate,{cancelled:true,reason:'busy'});assert.equal(resets,0);assert.deepEqual(engine.cached(plan),cached);
 release();assert.equal((await running).rows.length,2);
}));

function trialPreparation(createOptions){
 const module={exports:{}};
 const discovery=require('./src/features/candidates/search.js');
 const script=readFileSync(new URL('./src/features/candidates/generic-search.js',import.meta.url),'utf8');
 runInNewContext(script,{module,AbortController,setTimeout,clearTimeout,AstroNotes:require('./astronotes-core.js'),AstroNotesCandidateDiscovery:{...discovery},
  AstroNotesCandidateComposition:{...C,inverseSeeds:async()=>({seeds:[]})}});
 return module.exports.createGenericSearch({yieldTask:async()=>{},provider:{load:async()=>({points:recommendedPoints(1),coverage:{nextCursor:null}})},
  evaluate:async(p,q)=>recommendedRow(q),...createOptions});
}

test('trial persists rows and compact coverage without retrying confirmed sources',()=>{
 const source=readFileSync(new URL('./src/features/candidates/ui.js',import.meta.url),'utf8');
 const start=source.indexOf('const pendingSourceCount='),end=source.indexOf('AstroNotesCandidatePicker.importSearch=',start);
 assert(start>=0&&end>start);
 const picker={};
 const rows=[{id:'candidate',rank:[5,2]}];
 const requestedRegions=Array.from({length:480},(_,id)=>({id,bbox:[139,35,139.005,35.005]}));
 const loaded=Array.from({length:530},()=>({requestedRegions,failedRegions:[{id:1}]}));
 const result={rows,canContinue:true,coverage:{regions:480,timeDeferredPoints:3,retryPending:0,loaded}};
 runInNewContext(source.slice(start,end),{AstroNotesCandidatePicker:picker,engine:{cached:()=>result},snapshot:()=>plan,key:requestKey,distanceChoice:'near'});
 const saved=picker.exportSearch();
 assert.equal(saved.distanceChoice,'near'); assert(JSON.stringify(saved).length<1000);
 assert.equal(saved.result.rows,rows);
 assert.equal(saved.result.coverage.regions,480);
 assert.equal(saved.result.coverage.timeDeferredPoints,3);
 assert.equal(saved.result.coverage.retryPending,0);
 assert.equal(result.coverage.loaded.length,530);
 delete result.coverage.retryPending;
 assert.equal(picker.exportSearch().result.coverage.retryPending,1);
 result.coverage.loaded=[{failedRegions:[],missing:['time-budget']}];
 assert.equal(picker.exportSearch().result.coverage.retryPending,1);
 result.coverage.loaded=[];
 assert.equal(picker.exportSearch().result.coverage.retryPending,0);
});

test('trial restores cached rows after reload and appends only new candidates during continuation',async()=>{
 const points=recommendedPoints(2),coverage={nextCursor:null,fetchedRegions:[{id:'checked-now'}]};
 const api=trialPreparation({bodies,provider:{load:async()=>({points,coverage})},
  evaluate:async(p,q)=>({...recommendedRow(q),rank:[1,0]})});
 const saved={requestKey:requestKey(plan),rows:[{...recommendedRow(points[0]),rank:[5,2]},{id:'restored'}],
  canContinue:true,coverage:{loaded:[{fetchedRegions:[{id:'checked-before'}]}]}};
 assert.equal(api.prime(plan,saved),true);
 assert.equal(api.cached(plan).rows[1].id,'restored');
 const result=await api.searchRecommended(plan,{more:true});
 assert.equal(result.cancelled,undefined);
 assert.equal(result.rows.map(r=>r.id).join(','),'r0,restored,r1');
 assert.deepEqual(result.rows[0].rank,[5,2]);
 assert.deepEqual(result.rows[2].rank,[1,0]);
 assert.equal(result.coverage.loaded.length,1);
 assert.equal(result.coverage.loaded[0].fetchedRegions[0].id,'checked-now');
 assert.equal(result.counts.checked,2);
 assert.equal(result.canContinue,false);
});

test('trial keeps the restored result while preparing and rejects a duplicate caller before the solve',async()=>{
 let release,bodyLoads=0;const gate=new Promise(resolve=>release=resolve);
 const api=trialPreparation({bodies:{...bodies,ensure:()=>{bodyLoads++;return gate;}}}),saved={requestKey:requestKey(plan),rows:[{id:'restored'}]};
 assert.equal(api.prime(plan,saved),true);
 const search=api.searchRecommended(plan,{more:true});
 const duplicate=api.searchRecommended(plan,{more:true});
 assert.equal(api.cached(plan).rows[0].id,'restored');
 release();
 const [result,rejected]=await Promise.all([search,duplicate]);
 assert.equal(rejected.reason,'busy');
 assert.equal(bodyLoads,1);
 assert.equal(result.rows.map(r=>r.id).join(','),'restored,r0');
});

test('late inverse preparation cannot overwrite the result of the newer trial search',async()=>{
 let releaseOld,bodyLoads=0,current=true;
 const held=new Promise(resolve=>releaseOld=resolve);
 const api=trialPreparation({bodies:{...bodies,ensure:()=>++bodyLoads===1?held:Promise.resolve()}});
 const saved={requestKey:requestKey(plan),rows:[{id:'restored'}],canContinue:true};
 assert.equal(api.prime(plan,saved),true);
 const first=api.searchRecommended(plan,{more:true,isCurrent:()=>current});
 current=false;
 const second=await api.searchRecommended(plan,{more:true});
 assert.equal(second.rows.map(r=>r.id).join(','),'restored,r0');
 current=true;
 releaseOld();
 assert.equal((await first).reason,'stale-owner');
 assert.equal(api.cached(plan).rows.map(r=>r.id).join(','),'restored,r0');
 assert.equal(api.cached(plan).canContinue,false);
});

test('recommended continuation moves past a repeatedly slow point without discarding it or its page data',()=>recommendedFixture(async()=>{
 let now=0,slow=true;const seen=[],loads=[],points=recommendedPoints(3);
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{
  loads.push(o.cursor);return {points:o.cursor===0?points.slice(0,1):points.slice(1),marker:o.cursor,coverage:{nextCursor:o.cursor===0?1:null}};
 }},evaluate:async(p,q,data)=>{seen.push([q.id,data.marker]);if(q.id==='r0'&&slow)now+=13;return recommendedRow(q);}});
 const first=await engine.searchRecommended(plan,{hardBudgetMs:12});assert.equal(first.counts.checked,0);assert.equal(first.coverage.pendingPoints,1);
 const next=await engine.searchRecommended(plan,{more:true,hardBudgetMs:12});
 assert.equal(next.counts.checked,2);assert.deepEqual(next.rows.map(r=>r.id),['r1','r2']);assert.equal(next.canContinue,true);
 assert.equal(next.coverage.pendingPoints,1);assert.equal(next.coverage.timeDeferredPoints,1);assert.deepEqual(loads,[0,1]);
 slow=false;const done=await engine.searchRecommended(plan,{more:true,hardBudgetMs:12});
 assert.equal(done.canContinue,false);assert.equal(done.counts.checked,3);assert.equal(done.coverage.timeDeferredPoints,0);
 assert.deepEqual(done.rows.map(r=>r.id),['r1','r2','r0']);assert(seen.every(([id,page])=>page===(id==='r0'?0:1)));
}));

test('recommended timeout fairness precedes surface diversity while explicit cancellation preserves the pending point',()=>recommendedFixture(async()=>{
 for(const explicitCancel of [false,true]){
  let now=0,first=true;const seen=[],controller=new AbortController(),points=recommendedPoints(3);
  const shared={sourceId:'same',surfaceId:'same',surfaceAglM:0,eyeM:1.5,surfaceGeometry:{lines:[[[139,35],[139,36]]],polygons:[]}};
  Object.assign(points[0],shared);Object.assign(points[1],shared);
  const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
   seen.push(q.id);if(first){first=false;now+=13;if(explicitCancel)controller.abort();}return recommendedRow(q);
  }});
  const firstResult=await engine.searchRecommended(plan,{hardBudgetMs:12,signal:controller.signal});
  assert.equal(!!firstResult.cancelled,explicitCancel);
  const done=await engine.searchRecommended(plan,{more:true,hardBudgetMs:12});assert.equal(done.counts.checked,3);assert.equal(done.canContinue,false);
  assert.equal(seen[1],explicitCancel?'r0':'r1');assert.equal(new Set(done.rows.map(r=>r.id)).size,3);
 }
}));

test('recommended never-settling evaluation cannot starve other places or later commit after its deadline',()=>recommendedFixture(async()=>{
 const pending=[],seen=[],points=recommendedPoints(3);
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
  seen.push(q.id);if(q.id==='r0')await new Promise(resolve=>pending.push(resolve));return recommendedRow(q);
 }});
 const first=await engine.searchRecommended(plan,{hardBudgetMs:15});assert(first.paused);assert.equal(first.counts.checked,0);
 const second=await engine.searchRecommended(plan,{more:true,hardBudgetMs:15});
 assert.deepEqual(second.rows.map(r=>r.id),['r1','r2']);assert.equal(second.counts.checked,2);assert.equal(second.coverage.timeDeferredPoints,1);
 const third=await engine.searchRecommended(plan,{more:true,hardBudgetMs:15});
 assert.equal(third.canContinue,true);assert.equal(third.pauseReason,'time-budget');assert.equal(third.counts.checked,2);assert.equal(third.coverage.pendingPoints,1);
 for(const resolve of pending)resolve();await Promise.resolve();await Promise.resolve();
 assert.deepEqual(engine.cached(plan).rows,second.rows);assert.deepEqual(seen,['r0','r1','r2','r0','r0']);
}));

test('recommended record priority saves the first quota for new points without dropping known points or their page data',()=>recommendedFixture(async()=>{
 const totals=[];
 for(const priority of [false,true]){
  const points=recommendedPoints(132),known=points.slice(0,122),seen=[];let snapshots=0;
  const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{surveyed:async()=>known,load:async()=>({points:points.slice(122),marker:'new',coverage:{nextCursor:null}})},
   evaluate:async(p,q,data)=>{seen.push([q.id,data.marker??'known']);return {...recommendedRow(q),recorded:+q.id.slice(1)<122};}});
  const options={targetPlaces:8,countPlaces:rows=>rows.filter(r=>!r.recorded).length,
   deprioritizePoints:()=>{snapshots++;return p=>priority&&+p.id.slice(1)<122;}};
  const first=await engine.searchRecommended(plan,options);totals.push(first.counts.checked);
  assert.equal(first.rows.filter(r=>!r.recorded).length,8);assert.equal(first.coverage.pendingPoints,132-first.counts.checked);
  assert(snapshots<first.counts.checked+10,'record snapshot is not rebuilt for every queued point');
  const done=await engine.searchRecommended(plan,{...options,more:true,maxEvaluations:200});
  assert.equal(done.canContinue,false);assert.equal(done.counts.checked,132);assert.equal(new Set(seen.map(x=>x[0])).size,132);
  assert(seen.every(([id,marker])=>marker===(+id.slice(1)<122?'known':'new')));
 }
 assert.deepEqual(totals,[130,8]);
}));

test('recommended fixed record priority reads deletions on the next selection and does not add persistent skipped state',()=>recommendedFixture(async()=>{
 const points=recommendedPoints(4),seen=[];let recorded=new Set(['r0','r1']);
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{surveyed:async()=>points.slice(0,2),load:async()=>({points:points.slice(2),coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
  seen.push(q.id);if(q.id==='r2')recorded.delete('r0');return recommendedRow(q);
 }});
 const options={deprioritizePoints:()=>{const snapshot=new Set(recorded);return p=>snapshot.has(p.id);},maxEvaluations:2,targetPlaces:8};
 const first=await engine.searchRecommended(plan,options);assert.deepEqual(seen,['r2','r0']);assert.equal(first.coverage.pendingPoints,2);
 recorded.clear();const done=await engine.searchRecommended(plan,{...options,more:true});assert.equal(done.canContinue,false);
 assert.deepEqual(seen,['r2','r0','r1','r3']);assert.equal(done.counts.checked,4);
}));

test('road opt-in separates provider scope, evaluation and resumable caches while parks and riverbanks remain standard',()=>recommendedFixture(async()=>{
 const points=recommendedPoints(4).map((p,i)=>({...p,placeKind:['park','riverbank','sidewalk','unknown'][i]})),seen=[],scopes=[];
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{scopes.push([...o.pointKinds]);return {points,coverage:{nextCursor:null}};}},evaluate:async(p,q)=>{
  seen.push([!!p.includeRoads,q.id]);return {...recommendedRow(q),placeKind:q.placeKind==='sidewalk'?'road':q.placeKind};
 }});
 const standard=await engine.searchRecommended(plan);assert.deepEqual(standard.rows.map(r=>r.id),['r0','r1']);assert.equal(standard.counts.checked,2);
 assert.deepEqual(standard.rows.map(r=>r.placeKind),['park','riverbank']);
 const extendedPlan={...plan,includeRoads:true},extended=await engine.searchRecommended(extendedPlan,{maxEvaluations:2});
 assert.equal(extended.pauseReason,'point-budget');assert.deepEqual(extended.rows.map(r=>r.id),['r0','r1']);
 assert.equal((await engine.search(plan)).cached,true);assert.deepEqual(engine.cached(plan).rows,standard.rows);
 const done=await engine.searchRecommended(extendedPlan,{more:true});assert.deepEqual(done.rows.map(r=>r.id),['r0','r1','r2']);assert.equal(done.canContinue,false);
 assert.deepEqual(scopes,[['viewpoint','plaza','park','riverbank'],['viewpoint','plaza','park','riverbank','sidewalk','road']]);
 assert.deepEqual(seen,[[false,'r0'],[false,'r1'],[true,'r0'],[true,'r1'],[true,'r2']]);
}));

test('a park seed solved onto an independent road is offered only with road opt-in',()=>recommendedFixture(async()=>{
 const q={...recommendedPoints(1)[0],placeKind:'park'},engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points:[q],coverage:{nextCursor:null}})},
  evaluate:async()=>({...recommendedRow(q),placeKind:'road'})});
 assert.equal((await engine.searchRecommended(plan)).rows.length,0);
 assert.equal((await engine.searchRecommended({...plan,includeRoads:true})).rows.length,1);
}));

test('switching road scope cancels the old owner and does not publish its late road result into the standard cache',()=>recommendedFixture(async()=>{
 let release,entered;const ready=new Promise(r=>entered=r),controller=new AbortController(),q={...recommendedPoints(1)[0],placeKind:'sidewalk'};
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{load:async()=>({points:[q],coverage:{nextCursor:null}})},evaluate:async()=>{entered();await new Promise(r=>release=r);return {...recommendedRow(q),placeKind:'road'};}});
 const old=engine.searchRecommended({...plan,includeRoads:true},{signal:controller.signal});await ready;controller.abort();
 const standard=await engine.searchRecommended(plan);assert.equal(standard.rows.length,0);assert.equal(standard.counts.checked,0);
 release();assert((await old).cancelled);assert.equal(engine.cached(plan).rows.length,0);assert.equal(engine.cached(plan).counts.checked,0);
}));

test('explicit road scope admits unclassified surveyed places only with their classification evidence',()=>recommendedFixture(async()=>{
 for(const basis of ['research-kind','research-description','mapped-category','official-description','unclassified']){
 const evidence={kind:'surveyed-viewpoint',categoryEvidence:{basis,detail:'研究資料に施設種別なし',sourceUrls:['https://example.test/place']}},points=recommendedPoints(4).map(p=>({...p,placeKind:'unknown'}));
 points[0].sourceEvidence=evidence;points[1].sourceEvidence={kind:'surveyed-viewpoint'};points[2].sourceEvidence={...evidence,kind:'osm-mapped-walking-surface'};points[3].placeKind='road';
 const seen=[],engine=createGenericSearch({bodies,yieldTask:async()=>{},provider:{surveyed:async()=>points,load:async()=>({points:[],coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
  seen.push(q.id);return {...recommendedRow(q),placeKind:q.placeKind,sourceEvidence:q.sourceEvidence};
 }});
 assert.equal((await engine.searchRecommended(plan)).counts.checked,0);
 const extended=await engine.searchRecommended({...plan,includeRoads:true});assert.deepEqual(extended.rows.map(r=>r.id),['r0','r3']);assert.deepEqual(seen,['r0','r3']);
 assert.equal(extended.rows[0].placeKind,'unknown','an unclassified surveyed place is never renamed as a road or viewpoint');
 }
}));

test('default search streams late candidates and continues until ten places without a time cutoff',()=>recommendedFixture(async()=>{
 let now=0;const points=recommendedPoints(172),seen=[],published=[];
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
  seen.push(q.id);now+=500;return +q.id.slice(1)>=160?recommendedRow(q):{status:'no-overlap',recommend:false};
 }});
 const result=await engine.searchRecommended(plan,{onPage:(p,places)=>published.push({places,checked:p.counts.checked,now})});
 assert.equal(result.pauseReason,'enough-places');assert.equal(result.rows[0].id,'r160');assert.equal(result.rows.length,10);
 assert.equal(result.counts.checked,170);assert.equal(result.coverage.pendingPoints,2);assert.equal(new Set(seen).size,170);
 assert.deepEqual(published.find(p=>p.places===1),{places:1,checked:161,now:80500});
 assert(engine.restart(plan));
 const rechecked=await engine.searchRecommended(plan);
 assert.equal(rechecked.rows.length,10,'the old cached result does not increase the new search quota');
 assert.equal(rechecked.coverage.pendingPoints,2);
}));

test('a long point keeps its local work and search can finish below quota when the source is exhausted',()=>recommendedFixture(async()=>{
 let now=0;const calls=[],inside=[],points=recommendedPoints(2);
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q,data,options)=>{
  calls.push(q.id);for(let step=0;step<3;step++){now+=25000;await Promise.resolve();inside.push(options.isCurrent());}return recommendedRow(q);
 }});
 const result=await engine.searchRecommended(plan);
 assert.deepEqual(calls,['r0','r1']);assert(inside.every(Boolean));assert.equal(now,150000);
 assert.equal(result.canContinue,false);assert.equal(result.counts.checked,2);assert.equal(result.rows.length,2);
}));

test('slow optional map falls back to exact work and its late rejection cannot own the session',()=>recommendedFixture(async()=>{
 let rejectMap,mapCalls=0,providerCalls=0;const points=recommendedPoints(2);
 const engine=createGenericSearch({bodies,yieldTask:async()=>{},prefilter:{regions:()=>{mapCalls++;return new Promise((_,reject)=>rejectMap=reject);},point:()=>false},
  provider:{load:async()=>{providerCalls++;return {points,coverage:{nextCursor:null}};}},evaluate:async(p,q)=>recommendedRow(q)});
 const first=await engine.searchRecommended(plan,{mapBudgetMs:5,hardBudgetMs:1000,targetPlaces:1});assert.equal(first.rows.length,1);assert.equal(mapCalls,1);assert.equal(providerCalls,1);
 rejectMap(Error('late optional map'));await new Promise(resolve=>setImmediate(resolve));
 const done=await engine.searchRecommended(plan,{more:true});assert.equal(done.rows.length,2);assert.equal(done.canContinue,false);assert.equal(mapCalls,1);assert.equal(done.counts.mapRegions,0);
}));

test('retryable terrain transport failure preserves good rows and retries only on a later eligible action',()=>recommendedFixture(async()=>{
 let now=0,recovered=false;const seen=[],points=recommendedPoints(2);
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
  seen.push(q.id);return q.id==='r0'&&!recovered?{status:'unverified',recommend:false,upperQuality:{layer:'terrain',reason:'terrain-fetch'}}:recommendedRow(q);
 }});
 const first=await engine.searchRecommended(plan);assert.deepEqual(first.rows.map(r=>r.id),['r1']);assert.equal(first.coverage.retryPoints,1);assert.equal(first.pauseReason,'source-wait');assert.equal(first.counts.checked,1);
 await engine.searchRecommended(plan,{more:true});assert.deepEqual(seen,['r0','r1'],'retryAt blocks repeated immediate requests');
 recovered=true;now=first.retryAt;const done=await engine.searchRecommended(plan,{more:true});assert.deepEqual(done.rows.map(r=>r.id),['r1','r0']);assert.equal(done.canContinue,false);assert.equal(done.counts.checked,2);assert.deepEqual(seen,['r0','r1','r0']);
}));

test('permanent terrain failure is finite and stable missing data is never transport-retried',()=>recommendedFixture(async()=>{
 let now=0;const seen=[],points=recommendedPoints(3);
 const reasons=['terrain-fetch','missing-tile','upper-structure-height-unknown'];
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
  seen.push(q.id);return {status:'unverified',recommend:false,upperQuality:{layer:'terrain',reason:reasons[+q.id.slice(1)]}};
 }});
 const first=await engine.searchRecommended(plan);assert.equal(first.coverage.retryPoints,1);assert.equal(first.counts.unverified,2);assert.equal(seen.length,3);
 now=first.retryAt;const second=await engine.searchRecommended(plan,{more:true});assert.equal(second.pauseReason,'source-wait');assert.equal(second.rows.length,0);assert.equal(second.coverage.retryPoints,1);assert.deepEqual(seen,['r0','r1','r2','r0']);assert(second.retryAt>now);
}));

test('failed provider tiles resume their own pages without rewinding successful source work',()=>recommendedFixture(async()=>{
 let now=0;const calls=[],seen=[],points=recommendedPoints(3),tile={id:'failed-tile',bbox:[139,35,139.01,35.01],regionId:'fixture'};
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async(p,options)=>{
  calls.push(structuredClone(options.cursor));
  if(options.cursor===0)return {points:[points[0]],coverage:{nextCursor:null,failedRegions:[{...tile,reason:'network'}]}};
  assert.deepEqual(options.cursor.batchTiles,[tile]);
  return options.cursor.pointOffset?{points:[points[2]],coverage:{nextCursor:null}}:{points:[points[1]],coverage:{nextCursor:{...options.cursor,pointOffset:1}}};
 }},evaluate:async(p,q)=>{seen.push(q.id);return recommendedRow(q);}});
 const first=await engine.searchRecommended(plan);assert.equal(first.coverage.retrySources,1);assert.equal(first.rows.length,1);assert.equal(first.pauseReason,'source-wait');
 await engine.searchRecommended(plan,{more:true});assert.equal(calls.length,1);
 now=first.retryAt;const done=await engine.searchRecommended(plan,{more:true});assert.equal(done.canContinue,false);assert.equal(done.coverage.retrySources,0);assert.deepEqual(seen,['r0','r1','r2']);assert.equal(calls.length,3);
}));

test('an explicit retry prioritizes due failed points before a large unvisited provider tail',()=>recommendedFixture(async()=>{
 let now=0,recovered=false;const seen=[],cursors=[],points=recommendedPoints(3);
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{
  cursors.push(o.cursor);return o.cursor===0?{points:points.slice(0,2),coverage:{nextCursor:1}}:{points:[points[2]],coverage:{nextCursor:null}};
 }},evaluate:async(p,q)=>{seen.push(q.id);return q.id==='r0'&&!recovered?{status:'unverified',recommend:false,upperQuality:{layer:'terrain',reason:'terrain-fetch'}}:recommendedRow(q);}});
 const first=await engine.searchRecommended(plan,{targetPlaces:1});assert.equal(first.coverage.nextCursor,1);assert.equal(first.coverage.retryPoints,1);assert.deepEqual(cursors,[0]);
 recovered=true;now=5000;const next=await engine.searchRecommended(plan,{more:true,targetPlaces:1});
 assert.deepEqual(seen,['r0','r1','r0']);assert.deepEqual(cursors,[0],'the due point must not wait until all ordinary regions are fetched');assert.equal(next.rows.length,2);assert.equal(next.coverage.nextCursor,1);
 const done=await engine.searchRecommended(plan,{more:true});assert.equal(done.rows.length,3);assert.equal(done.canContinue,false);
}));

test('a retried point definitively hidden by the now-ready map leaves the retry queue',()=>recommendedFixture(async()=>{
 let now=0,hidden=false,evaluations=0;const points=recommendedPoints(1);
 const engine=createGenericSearch({now:()=>now,bodies,yieldTask:async()=>{},prefilter:{regions:async(p,regions)=>({regions,context:{}}),point:()=>!hidden},
  provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async()=>{evaluations++;return {status:'unverified',recommend:false,upperQuality:{layer:'terrain',reason:'terrain-fetch'}};}});
 const first=await engine.searchRecommended(plan);assert.equal(first.coverage.retryPoints,1);assert.equal(first.counts.checked,0);
 hidden=true;now=first.retryAt;const done=await engine.searchRecommended(plan,{more:true});
 assert.equal(done.canContinue,false);assert.equal(done.counts.checked,1);assert.equal(done.counts.blocked,1);assert.equal(done.coverage.retryPoints,0);assert.equal(evaluations,1);
}));

test('held transport failures share the deferred buffer with queued work and recover without dropping a cursor',()=>recommendedFixture(async()=>{
 let now=0,recovered=false;const seen=[],loads=[],held=[],points=recommendedPoints(12),pageSize=4,limit=3;
 const engine=createGenericSearch({now:()=>now,maxDeferredPoints:limit,bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{
  loads.push(o.cursor);const index=Number(o.cursor);return {points:points.slice(index*pageSize,(index+1)*pageSize),coverage:{nextCursor:index<2?index+1:null}};
 }},evaluate:async(p,q)=>{seen.push(q.id);return recovered?recommendedRow(q):{status:'unverified',recommend:false,upperQuality:{layer:'terrain',reason:'terrain-fetch'}};}});
 const options={targetPlaces:20,onPage:p=>held.push(p.coverage.pendingPoints+p.coverage.retryPending)};
 const first=await engine.searchRecommended(plan,options);assert.equal(first.pauseReason,'source-wait');assert.deepEqual(loads,[0]);assert.equal(first.coverage.retryPoints,4);assert.equal(first.coverage.nextCursor,1);assert(first.retryAt>now);
 for(let i=0;i<3;i++)await engine.searchRecommended(plan,{...options,more:true});assert.deepEqual(loads,[0],'the full held buffer cannot pull more pages or retry before its deadline');
 now=first.retryAt;recovered=true;const done=await engine.searchRecommended(plan,{...options,more:true});
 assert.equal(done.canContinue,false);assert.equal(done.rows.length,12);assert.equal(done.counts.checked,12);assert.deepEqual(loads,[0,1,2]);
 assert(held.every(n=>n<=limit+pageSize),'one provider page is the only allowed overshoot');assert.equal(new Set(seen).size,12);
}));

test('retry source pages cannot grow held point failures by another page on each retry',()=>recommendedFixture(async()=>{
 let now=0,initialRecovered=false,allRecovered=false;const calls=[],held=[],points=recommendedPoints(9),tiles=['a','b'].map(id=>({id,bbox:[139,35,139.01,35.01]}));
 const engine=createGenericSearch({now:()=>now,maxDeferredPoints:3,bodies,yieldTask:async()=>{},provider:{load:async(p,o)=>{
  const id=o.cursor===0?'initial':o.cursor.batchTiles[0].id;calls.push(id);
  return id==='initial'?{points:[points[0]],coverage:{nextCursor:null,failedRegions:tiles}}:{points:points.slice(id==='a'?1:5,id==='a'?5:9),coverage:{nextCursor:null}};
 }},evaluate:async(p,q)=>allRecovered||initialRecovered&&q.id==='r0'?recommendedRow(q):{status:'unverified',recommend:false,upperQuality:{layer:'terrain',reason:'terrain-fetch'}}});
 const options={targetPlaces:20,onPage:p=>held.push(p.coverage.pendingPoints+p.coverage.retryPending)};
 const first=await engine.searchRecommended(plan,options);assert.equal(first.coverage.retryPending,3);assert.deepEqual(calls,['initial']);
 now=first.retryAt;initialRecovered=true;const next=await engine.searchRecommended(plan,{...options,more:true});
 assert.deepEqual(calls,['initial','a']);assert.equal(next.coverage.retryPending,5);assert.equal(next.coverage.retryPoints,4);
 now=Math.max(now+10000,next.retryAt);const waiting=await engine.searchRecommended(plan,{...options,more:true});assert.deepEqual(calls,['initial','a']);assert.equal(waiting.coverage.retryPending,5);assert(waiting.retryAt>now,'a blocked ready source must not hide the actual point retry wait');
 now+=60000;allRecovered=true;const done=await engine.searchRecommended(plan,{...options,more:true});assert.deepEqual(calls,['initial','a','b']);assert.equal(done.rows.length,9);assert.equal(done.canContinue,false);
 assert(held.every(n=>n<=3+4),'held work remains within the buffer plus one returned provider page');
}));

// 2026-12-27 検索の高速化: 候補と順番を変えずに、並べて読む・届かない所を外す・同じ場所の残りを省く。
test('looking ahead keeps the order, the rows and the counts, and stops when the batch is cancelled',()=>recommendedFixture(async()=>{
 const points=recommendedPoints(24),run=async lookAhead=>{
  const order=[];let active=0,peak=0;
  const engine=createGenericSearch({bodies,lookAhead,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{
   peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,Number(q.id.slice(1))%3));active--;order.push(q.id);
   return Number(q.id.slice(1))%2?recommendedRow(q):{recommend:false,status:'model-blocked'};}});
  const result=await engine.searchRecommended(plan,{targetPlaces:50});
  return {rows:result.rows.map(r=>r.id),counts:result.counts,peak,evaluated:order.length};};
 const plain=await run(1),ahead=await run(8);
 assert.equal(plain.peak,1);assert(ahead.peak>1&&ahead.peak<=8,String(ahead.peak));
 assert.deepEqual(ahead.rows,plain.rows);assert.deepEqual(ahead.counts,plain.counts);assert.equal(ahead.evaluated,24,'each point once');
 let current=true,late=0;
 const stopped=createGenericSearch({bodies,lookAhead:8,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},evaluate:async(p,q,d,{isCurrent})=>{
  await new Promise(r=>setTimeout(r,2));if(q.id==='r0')current=false;else if(!isCurrent())late++;return recommendedRow(q);}});
 assert((await stopped.searchRecommended(plan,{isCurrent:()=>current})).cancelled);await new Promise(r=>setTimeout(r,20));
 assert(late>0,'work started ahead sees the cancellation');
}));
test('places beyond the reach of the upper-tower check are never evaluated; other targets keep them',()=>recommendedFixture(async()=>{
 const far=[{...point,id:'near',surfaceId:'near',latitude:35.1},{...point,id:'far',surfaceId:'far',latitude:35.6}];
 const run=async reachM=>{const seen=[];const engine=createGenericSearch({bodies,reachM,yieldTask:async()=>{},provider:{load:async()=>({points:far,coverage:{nextCursor:null}})},evaluate:async(p,q)=>{seen.push(q.id);return recommendedRow(q);}});
  await engine.searchRecommended(plan);return seen;};
 assert.deepEqual(await run(()=>50000),['near']);assert.deepEqual(await run(()=>Infinity),['near','far']);
 const Q=require('./src/features/candidates/tower-quality.js');assert.equal(Q.reachM({...target,rim:[]}),Infinity);assert.equal(Q.reachM({id:'skytree',parts:[{id:'deck',m:350},{id:'tip',m:634}]}),50000);
}));
test('one place stops after enough standing points; near trees count half, other banks and surveyed places stay',()=>recommendedFixture(async()=>{
 const step=.0001,make=(id,i,more={})=>({...point,id,surfaceId:id,placeId:'osm/way/1',latitude:35+i*step,...more});
 const run=async(points,quality=()=>({}))=>{const seen=[];const engine=createGenericSearch({bodies,enoughPoints:3,yieldTask:async()=>{},provider:{load:async()=>({points,coverage:{nextCursor:null}})},
  evaluate:async(p,q)=>{seen.push(q.id);return {...recommendedRow(q),quality:quality(q)};}});const result=await engine.searchRecommended(plan,{targetPlaces:50});return {seen:seen.length,ids:seen,skipped:result.counts.sameArea};};
 const park=Array.from({length:12},(_,i)=>make('p'+i,i));
 assert.deepEqual([(await run(park)).seen,(await run(park)).skipped],[3,9]);
 assert.equal((await run(park,()=>({upperTower:{nearTrees:true}}))).seen,6,'keeps looking for a spot without a tree');
 const mixed=await run([...park,make('surveyed',3,{surveyedTargets:['user-arbitrary']}),make('away',60)]);assert(mixed.ids.includes('surveyed')&&mixed.ids.includes('away'));
 const next=await run([...park,...Array.from({length:4},(_,i)=>make('next'+i,i+4,{placeId:'osm/way/2'}))]);assert.equal(next.ids.filter(id=>id.startsWith('next')).length,3,'another park nearby is a place of its own');
 const bank=side=>({placeKind:'riverbank',sourceEvidence:{riverBank:{river:'R',side}}});
 const banks=await run([...Array.from({length:5},(_,i)=>make('l'+i,i,bank(-1))),...Array.from({length:5},(_,i)=>make('r'+i,i+5,bank(1)))]);
 assert.equal(banks.ids.filter(id=>id[0]==='l').length,3);assert.equal(banks.ids.filter(id=>id[0]==='r').length,3);
}));
