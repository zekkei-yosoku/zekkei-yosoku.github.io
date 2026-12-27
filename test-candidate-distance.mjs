// 2026-12-27 対象からの距離の下限と、候補の距離・方角の表示。指定が無い時は従来の探索と鍵のまま。
import './astronotes-core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
globalThis.AstroNotesLibrary??=require('./astronotes-library.js');
globalThis.AstroNotesCandidateDiscovery??=require('./src/features/candidates/search.js');
globalThis.AstroNotesCandidateComposition??=require('./src/features/candidates/composition.js');
const {farSeeds,requestKey,createGenericSearch}=require('./src/features/candidates/generic-search.js');
const {compare}=require('./src/features/candidates/candidate-picker.js');
const target={id:'skytree',latitude:35.7101,longitude:139.8107,groundM:2,parts:[{id:'tip',m:636}]};
const south=km=>({latitude:target.latitude-km/111.195,longitude:target.longitude});
const plan={owner:'a',body:'moon',target,partId:'tip',at:Date.parse('2026-12-24T12:00:00+09:00')};

test('指定なしは種も鍵も変えない',()=>{
 const inverse={seeds:[{...south(1),radiusM:250}]};
 assert.equal(farSeeds(inverse,plan),inverse);assert.equal(farSeeds(inverse,{...plan,minDistanceM:0}),inverse);
 assert.equal(requestKey({...plan,minDistanceM:0}),requestKey(plan));assert.notEqual(requestKey({...plan,minDistanceM:5000}),requestKey(plan));
});
test('種は、その半径のどこかが下限を越えていれば残す',()=>{
 const near={...south(3),radiusM:250},edge={...south(4.9),radiusM:300},far={...south(9),radiusM:250};
 assert.deepEqual(farSeeds({seeds:[near,edge,far],partial:true},{...plan,minDistanceM:5000}),{seeds:[edge,far],partial:true});
});
async function run(minDistanceM){
 const evaluated=[],near={...south(2),sourceId:'n',placeKind:'park'},far={...south(8),sourceId:'f',placeKind:'park'},known={...south(3),sourceId:'k',placeKind:'viewpoint',surveyedTargets:['skytree']};
 const inverse=AstroNotesCandidateComposition.inverseSeeds;
 AstroNotesCandidateComposition.inverseSeeds=async()=>({seeds:[{...south(2),radiusM:300,distanceM:2000,at:plan.at},{...south(8),radiusM:300,distanceM:8000,at:plan.at}]});
 try{
  const engine=createGenericSearch({provider:{surveyed:async()=>[known],load:async()=>({points:[near,far],coverage:{nextCursor:null}})},bodies:{ensure:async()=>{}},yieldTask:async()=>{},
   evaluate:async(p,point)=>{evaluated.push(point.sourceId);return {recommend:true,id:point.sourceId,placeKind:point.placeKind,place:point,event:{at:p.at},additionalCandidates:[{recommend:true,id:point.sourceId+'2',placeKind:point.placeKind,place:point,event:{at:p.at}}]};}});
  const result=await engine.searchRecommended({...plan,...(minDistanceM?{minDistanceM}:{})});
  return {ids:result.rows.map(r=>r.id).sort(),evaluated:evaluated.sort(),checked:result.counts.checked,span:[result.coverage.span.fromM,result.coverage.span.toM].map(m=>Math.round(m/1000)),tooNear:result.counts.tooNear};
 }finally{AstroNotesCandidateComposition.inverseSeeds=inverse;}
}
test('下限より近い地点は候補にせず、調査済みの近い地点は計算もしない',async()=>{
 assert.deepEqual(await run(0),{ids:['f','f2','k','k2','n','n2'],evaluated:['f','k','n'],checked:3,span:[2,8],tooNear:0});
 assert.deepEqual(await run(5000),{ids:['f','f2'],evaluated:['f','n'],checked:3,span:[2,8],tooNear:2});
});
test('距離順は遠い順と近い順で並ぶ',()=>{
 const entry=(id,km)=>({id,km,index:0,types:['park'],row:{place:{name:id},event:{at:1}}}),list=[entry('a',2),entry('b',12),entry('c',5)];
 assert.deepEqual([...list].sort((a,b)=>compare(a,b,'distance-desc')).map(e=>e.id),['b','c','a']);
 assert.deepEqual([...list].sort((a,b)=>compare(a,b,'distance')).map(e=>e.id),['a','c','b']);
});
