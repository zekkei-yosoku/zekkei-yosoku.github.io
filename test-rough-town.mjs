// 2026-12-29 ユーザー「タワテラ見ると周りの建物が表示されないんだけど」: 浦安市は建物の高さのデータ（PLATEAU）が無く、
// 見え方は何も描かず、何も断っていなかった。同梱の実データで、断る所と断らない所、足す建物を確かめる。
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import vm from 'node:vm';
import {stripModuleSyntax} from './tools/source-modules.mjs';
const require=createRequire(import.meta.url);require('./astronotes-core.js');const Terrain=require('./astronotes-terrain.js'),Align=require('./astronotes-align.js');
const buildings=JSON.parse(readFileSync('data/tall-buildings.json','utf8')).buildings.map(b=>({latitude:b[0]/1e5,longitude:b[1]/1e5,heightM:b[2],radiusM:b[3]}));
const urls=[];
function load({fail=false,ground=3,dataBase=null}={}){
 const g=vm.createContext({AstroNotes:globalThis.AstroNotes,AstroNotesTerrain:{...Terrain,tileElevations:async l=>l.map(()=>ground)},document:{querySelector:()=>dataBase&&{content:dataBase}},
  fetch:async url=>fail?{ok:false,status:503}:{ok:true,json:async()=>(urls.push(url),JSON.parse(readFileSync(url.split('?')[0].replace(/^\.\.\//,''),'utf8')))}});
 vm.runInContext(stripModuleSyntax(readFileSync('src/features/framing/scene/rough-town.js','utf8'))+'\nglobalThis.api={readRoughTown,roughTownNote,withRoughTowers};',g);return g.api;
}
const look=(api,id,observer,halfWidthDeg=8)=>{const target=Align.targetById(id),at=[observer.latitude,observer.longitude,target.latitude,target.longitude];
 return api.readRoughTown({observer,target,distanceKm:Terrain.distanceKm(...at),azimuth:Terrain.bearing(...at),spanDeg:40},{buildings:async()=>buildings,angleOf:(d,top)=>Math.atan2(top-3,d*1000)*180/Math.PI,halfWidthDeg});};
const wakasu={latitude:35.6241,longitude:139.8389},kasai={latitude:35.6415,longitude:139.8605};
test('舞浜の対象では、データが無いと断り、手前の20m以上の建物を目安に足す。対象そのものは足さない',async()=>{
 const api=load();for(const [id,from] of [['tower-terror',wakasu],['cinderella',kasai],['tinkerbell',kasai]]){
  const r=await look(api,id,from),t=Align.targetById(id);assert.equal(r.noData,true,id);
  for(const b of r.towers)assert(Terrain.distanceKm(b.latitude,b.longitude,t.latitude,t.longitude)*1000>b.radiusM,id+': 対象を手前の建物に数えない');
 }
 const r=await look(api,'tower-terror',wakasu);assert(r.towers.length>5);assert(r.towers.every(b=>b.angle>0&&b.angle<5));
 assert.equal(api.roughTownNote(r),'この辺りは建物の高さのデータがありません。影は高さ20m以上の建物の目安です');
 // 望遠で影がまだ図の外にあっても、動かせば見えるので説明を消さない。
 assert.equal(api.roughTownNote(await look(api,'tower-terror',wakasu,1)),api.roughTownNote(r));
 // 地面の標高を読めない時は、海面（0m）でなく目標の地面とみなす。
 const target=Align.targetById('tower-terror'),low=await look(load({ground:0}),'tower-terror',wakasu),same=await look(load({ground:target.groundM}),'tower-terror',wakasu);
 assert(target.groundM>0);assert.deepEqual(Array.from(low.towers,b=>b.angle),Array.from(same.towers,b=>b.angle));
});
test('試用版は本体のデータを読む',async()=>{
 urls.length=0;const r=await look(load({dataBase:'../data/'}),'tower-terror',wakasu);assert.equal(r.noData,true);assert(urls.length>1&&urls.every(u=>u.startsWith('../data/building-heights/')));
});
test('データのある街では何も足さず、何も断らない',async()=>{
 const api=load();for(const [id,from] of [['skytree',{latitude:35.7163,longitude:139.8300}],['tokyotower',{latitude:35.6500,longitude:139.7600}],['tocho-building',{latitude:35.6800,longitude:139.7100}]]){
  const r=await look(api,id,from);assert.equal(r.towers.length,0,id);assert.equal(api.roughTownNote(r),'',id);}
});
test('区画の一覧を読めない時は、データが無いとは言わない',async()=>{await assert.rejects(look(load({fail:true}),'tower-terror',wakasu));});
test('目安の影は、読めた街並みの高い方を残し、自分の幅だけに掛かる',()=>{
 const api=load(),rows=[{angle:2,complete:true},{angle:-Infinity,complete:false},{angle:.2,complete:true}],towers=[{bearing:0,halfDeg:1.2,angle:1}];
 assert.deepEqual(Array.from(api.withRoughTowers(rows,[359,0,3],1,towers),r=>r.angle),[2,1,.2]);
 assert.deepEqual(Array.from(api.withRoughTowers(null,[359,0,3],1,towers),r=>r.angle),[1,1,-Infinity]);
});
