// 2026-12-27 対象からの距離の下限と、候補の距離・方角の表示。指定が無い時は従来の探索と鍵のまま。
import './astronotes-core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
globalThis.AstroNotesLibrary??=require('./astronotes-library.js');
globalThis.AstroNotesCandidateDiscovery??=require('./src/features/candidates/search.js');
globalThis.AstroNotesCandidateComposition??=require('./src/features/candidates/composition.js');
const {distanceSeeds,regionsFor,requestKey,createGenericSearch}=require('./src/features/candidates/generic-search.js');
const {compare}=require('./src/features/candidates/candidate-picker.js');
const target={id:'skytree',latitude:35.7101,longitude:139.8107,groundM:2,parts:[{id:'tip',m:636}]};
const south=km=>({latitude:target.latitude-km/111.195,longitude:target.longitude});
const plan={owner:'a',body:'moon',target,partId:'tip',at:Date.parse('2026-12-24T12:00:00+09:00')};

test('指定なしは種も鍵も変えない',()=>{
 const inverse={seeds:[{...south(1),radiusM:250}]};
 assert.equal(distanceSeeds(inverse,plan),inverse);assert.equal(distanceSeeds(inverse,{...plan,minDistanceM:0}),inverse);
 assert.equal(requestKey({...plan,minDistanceM:0}),requestKey(plan));assert.notEqual(requestKey({...plan,minDistanceM:5000}),requestKey(plan));
});
test('種は、その半径のどこかが下限を越えていれば残す',()=>{
 const near={...south(3),radiusM:250},edge={...south(4.9),radiusM:300},far={...south(9),radiusM:250};
 assert.deepEqual(distanceSeeds({seeds:[near,edge,far],partial:true},{...plan,minDistanceM:5000}),{seeds:[edge,far],partial:true});
});
async function run(minDistanceM,maxDistanceM=0){
 const evaluated=[],near={...south(2),sourceId:'n',placeKind:'park'},far={...south(8),sourceId:'f',placeKind:'park'},known={...south(3),sourceId:'k',placeKind:'viewpoint',surveyedTargets:['skytree']};
 const inverse=AstroNotesCandidateComposition.inverseSeeds;
 AstroNotesCandidateComposition.inverseSeeds=async()=>({seeds:[{...south(2),radiusM:300,distanceM:2000,at:plan.at},{...south(8),radiusM:300,distanceM:8000,at:plan.at}]});
 try{
  const engine=createGenericSearch({provider:{surveyed:async()=>[known],load:async()=>({points:[near,far],coverage:{nextCursor:null}})},bodies:{ensure:async()=>{}},yieldTask:async()=>{},
   evaluate:async(p,point)=>{evaluated.push(point.sourceId);return {recommend:true,id:point.sourceId,placeKind:point.placeKind,place:point,event:{at:p.at},additionalCandidates:[{recommend:true,id:point.sourceId+'2',placeKind:point.placeKind,place:point,event:{at:p.at}}]};}});
  const result=await engine.searchRecommended({...plan,...(minDistanceM?{minDistanceM}:{}),...(maxDistanceM?{maxDistanceM}:{})});
  return {ids:result.rows.map(r=>r.id).sort(),evaluated:evaluated.sort(),checked:result.counts.checked,span:[result.coverage.span.fromM,result.coverage.span.toM].map(m=>Math.round(m/1000)),offDistance:result.counts.offDistance};
 }finally{AstroNotesCandidateComposition.inverseSeeds=inverse;}
}
test('下限より近い地点は候補にせず、調査済みの近い地点は計算もしない',async()=>{
 assert.deepEqual(await run(0),{ids:['f','f2','k','k2','n','n2'],evaluated:['f','k','n'],checked:3,span:[2,8],offDistance:0});
 assert.deepEqual(await run(5000),{ids:['f','f2'],evaluated:['f','n'],checked:3,span:[2,8],offDistance:2});
});
test('近くだけの指定は、上限より遠い地点を候補にせず、鍵も分ける',async()=>{
 assert.deepEqual((await run(0,5000)).ids,['k','k2','n','n2']);assert.notEqual(requestKey({...plan,maxDistanceM:5000}),requestKey({...plan,minDistanceM:5000}));
 const near={...south(3),radiusM:250},edge={...south(5.2),radiusM:300},far={...south(9),radiusM:250};
 assert.deepEqual(distanceSeeds({seeds:[near,edge,far]},{...plan,maxDistanceM:5000}).seeds,[near,edge]);
});
test('距離順は遠い順と近い順で並ぶ',()=>{
 const entry=(id,km)=>({id,km,index:0,types:['park'],row:{place:{name:id},event:{at:1}}}),list=[entry('a',2),entry('b',12),entry('c',5)];
 assert.deepEqual([...list].sort((a,b)=>compare(a,b,'distance-desc')).map(e=>e.id),['b','c','a']);
 assert.deepEqual([...list].sort((a,b)=>compare(a,b,'distance')).map(e=>e.id),['a','c','b']);
});
test('探す順は、見本の写真のような低い角度（1〜4°）を先に、見上げる場所と1°未満を後にする',()=>{
 const seed=(km,bodyAltitude)=>({...south(km),radiusM:200,bodyAltitude}),order=regionsFor([seed(2,17),seed(5,7),seed(60,.3),seed(26,1.4)]),first=km=>order.findIndex(r=>Math.abs((r.bbox[1]+r.bbox[3])/2-south(km).latitude)<.004);
 assert.equal(first(26),0);assert(first(5)<first(2));assert(first(60)>first(26));
});
test('低い天体が10分で遠くまで動く間も、探索の起点が50kmまで1.5kmほどの間隔で続く（鷺沼北公園が抜けない）',async()=>{
 const C=AstroNotesCandidateComposition,Bodies=globalThis.AstroNotesBodies??=require('./astronotes-bodies.js');
 const day=Date.parse('2026-11-25T12:00:00+09:00'),{seeds}=await C.inverseSeeds({...plan,at:day,timeSpec:{kind:'day',at:day}},{bodies:Bodies});
 const near=(p,q)=>Math.hypot((p.latitude-q.latitude)*111.195,(p.longitude-q.longitude)*90.4),park={latitude:35.58386,longitude:139.56853};
 assert(Math.min(...seeds.map(s=>near(s,park)))<1.75,'鷺沼北公園の近くに起点が無い');
});
test('月の入り際も、高い地面に立つ所の起点が50kmまで続く',async()=>{
 const C=AstroNotesCandidateComposition,Bodies=globalThis.AstroNotesBodies??=require('./astronotes-bodies.js');
 const day=Date.parse('2026-12-09T12:00:00+09:00'),{seeds}=await C.inverseSeeds({...plan,limb:'upper',at:day,timeSpec:{kind:'day',at:day}},{bodies:Bodies});
 // 起点は月の縁そのものと、許容幅だけ上下した角度の3通り。それぞれが途切れない。
 const offset=s=>{const p=s.priority-Math.abs(s.assumedGroundM-target.groundM)/10000;if(p<.1)return 0;const same=seeds.filter(t=>t.at===s.at&&t.assumedGroundM===s.assumedGroundM&&t.priority===s.priority);return s.distanceM===Math.min(...same.map(t=>t.distanceM))&&s.distanceM<seeds.find(t=>t.at===s.at&&t.assumedGroundM===s.assumedGroundM&&t.priority<.1)?.distanceM?1:-1;};
 for(const h of new Set(seeds.map(s=>s.assumedGroundM))){
  for(const step of [0,-1,1]){const far=seeds.filter(s=>s.assumedGroundM===h&&offset(s)===step&&s.at>=Date.parse('2026-12-09T15:00:00+09:00')&&s.at<=Date.parse('2026-12-09T17:00:00+09:00')&&s.distanceM<48000).map(s=>s.distanceM).sort((a,b)=>a-b);
  for(let i=1;i<far.length;i++)assert(far[i]-far[i-1]<3500,h+'m '+Math.round(far[i-1])+'→'+Math.round(far[i]));}
 }
});
test('取り消した探索は起点を作らない',async()=>{
 let calls=0;const day=Date.parse('2026-11-25T12:00:00+09:00');
 const r=await AstroNotesCandidateComposition.inverseSeeds({...plan,at:day,timeSpec:{kind:'day',at:day}},{bodies:{state:()=>{calls++;return {};}},isCurrent:()=>false});
 assert.equal(r.reason,'cancelled');assert(calls<=1);
});
