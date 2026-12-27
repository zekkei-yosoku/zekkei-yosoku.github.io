import './astronotes-core.js'; // 候補探索の部品はブラウザと同じく core（globalThis.AstroNotes）を先に読む
import './test-fixtures/candidate-bytes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {searchRules} from './tools/build-index.mjs';
const require=createRequire(import.meta.url),P=require('./src/features/candidates/prepared-answers.js'),{requestKey,createGenericSearch}=require('./src/features/candidates/generic-search.js');
const at=Date.parse('2027-01-15T00:00:00+09:00'),sha=b=>createHash('sha256').update(b).digest('hex');
const plan=(extra={})=>({owner:'someone',body:'sun',target:{id:'skytree',latitude:35.71,longitude:139.81},partId:'__whole',limb:'center',matchMode:'overlap',profile:'building-near',strict:null,composition:null,
 timeWindow:{kind:'none'},timeSpec:{kind:'day',at,timezone:'Asia/Tokyo'},atmosphere:'[{"mode":"auto"}]',lens:{mode:'unspecified'},extraTargets:[],requireAllTargets:null,minDistanceM:6000,...extra});
const answer=p=>({key:requestKey(p),result:{requestKey:requestKey(p),cached:true,canContinue:false,counts:{checked:5},coverage:{regions:3},rows:[{id:'a',requestKey:requestKey(p),visibility:{rays:[1]},place:{name:'川沿い'},event:{at:at+5}}]}});
function source({rules='r1',indexRules='r1',day='2027-01-15',file=null}={}){
 const made=answer(plan({owner:'maker'})),bytes=file||gzipSync(JSON.stringify(P.pack(made,'2026-12-28'))),hash=sha(gzipSync(JSON.stringify(P.pack(made,'2026-12-28')))).slice(0,16),read=[];
 const index={format:P.FORMAT,rules:indexRules,sets:{'skytree-sun':{key:P.conditions(made.key).key,days:{[day]:hash}}}};
 return {read,answers:P.create({rules,load:async()=>index,fetchImpl:async url=>{read.push(url);return new Response(bytes);}})};
}

test('the answer made with another account comes back as this account’s own search result',async()=>{
 const {answers,read}=source(),key=requestKey(plan()),saved=await answers.find(key);
 assert.equal(saved.requestKey,key);assert.equal(saved.rows[0].requestKey,key);assert.equal(saved.preparedOn,'2026-12-28');assert.equal(saved.rows[0].visibility,undefined);
 assert.match(read[0],/skytree-sun\/2027-01-15\.json\.gz\?v=/);
 const engine=createGenericSearch({provider:{},evaluate:()=>null,bodies:{}});
 assert.equal(engine.prime(plan(),saved),true);assert.equal(engine.cached(plan()).rows.length,1);
});
test('any other condition, day or time range is searched as before, without reading a day',async()=>{
 for(const other of [{minDistanceM:0},{body:'moon'},{matchMode:'limb'},{includeRoads:true},{lens:{mode:'evaluate',focal:200}},{atmosphere:'[{"mode":"manual"}]'},{target:{id:'skytree',latitude:35.72,longitude:139.81}},
  {timeSpec:{kind:'day',at:at+86400000,timezone:'Asia/Tokyo'}},{timeSpec:{kind:'window',start:at,end:at+3600000}},{timeSpec:{kind:'instant',at}},{pointNight:true},{seedBand:{key:'x'}}]){
  const {answers,read}=source();assert.equal(await answers.find(requestKey(plan(other))),null,JSON.stringify(other));assert.equal(read.length,0);
 }
});
test('an answer made with other search rules is not used',async()=>{
 const {answers,read}=source({indexRules:'old'});assert.equal(await answers.find(requestKey(plan())),null);assert.equal(read.length,0);
 assert.equal(await source({rules:'',indexRules:''}).answers.find(requestKey(plan())),null);
});
test('a day filed under another day or condition is refused',()=>{
 const packed=P.pack(answer(plan()),'2026-12-28'),next=requestKey(plan({timeSpec:{kind:'day',at:at+86400000,timezone:'Asia/Tokyo'}}));
 assert(P.unpack(packed,requestKey(plan())));assert.equal(P.unpack(packed,next),null);assert.equal(P.unpack(packed,requestKey(plan({body:'moon'}))),null);
 assert.equal(P.unpack({...packed,date:'2027-01-16'},next),null,'候補の時刻が別の日');
});
test('a cancelled search stops reading the answer',async()=>{
 const own=new AbortController();let stopped=false;const index={format:P.FORMAT,rules:'r1',sets:{'skytree-sun':{key:P.conditions(requestKey(plan())).key,days:{'2027-01-15':'x'}}}};
 const answers=P.create({rules:'r1',load:async()=>index,fetchImpl:(u,{signal})=>new Promise((_,no)=>signal.addEventListener('abort',()=>{stopped=true;no(Error('aborted'));}))});
 const job=answers.find(requestKey(plan()),own.signal);setTimeout(()=>own.abort(),5);assert.equal(await job,null);assert.equal(stopped,true);
});
test('a damaged day is refused, and one that does not arrive is given up',async()=>{
 await assert.rejects(source({file:gzipSync('{}')}).answers.find(requestKey(plan())),/prepared-answer-version/);
 let stopped=false;const index={format:P.FORMAT,rules:'r1',sets:{'skytree-sun':{key:P.conditions(requestKey(plan())).key,days:{'2027-01-15':'x'}}}};
 const answers=P.create({rules:'r1',timeoutMs:20,load:async()=>index,fetchImpl:(u,{signal})=>new Promise((_,no)=>signal.addEventListener('abort',()=>{stopped=true;no(Error('aborted'));}))});
 assert.equal(await answers.find(requestKey(plan())),null);assert.equal(stopped,true);
});
test('the delivered days match their index and the current search rules',()=>{
 const dir='data/candidate-answers/',index=JSON.parse(fs.readFileSync(dir+'index.json','utf8'));
 assert.equal(index.rules,searchRules(),'検索の規則かデータが変わった。答えが変わる変更なら node tools/build-candidate-answers.cjs で作り直す。変わるはずのない整理だけ --verify 24（抜き取り。同じなら版だけ更新）');
 assert(Object.keys(index.sets).length>0);
 for(const [set,{key,days}] of Object.entries(index.sets)){
  const files=fs.readdirSync(dir+set).filter(n=>n.endsWith('.json.gz')).map(n=>n.slice(0,10)).sort();assert.deepEqual(files,Object.keys(days).sort(),set);
  const parts=JSON.parse(key);assert.equal(parts[0],'');assert.equal(parts[2].id+'-'+parts[1],set);
  for(const [date,hash] of Object.entries(days)){
   const bytes=fs.readFileSync(dir+set+'/'+date+'.json.gz');assert(sha(bytes).startsWith(hash),set+date);
   const {result,format,...file}=JSON.parse(gunzipSync(bytes));assert.equal(format,P.FORMAT);assert.equal(file.key,key);assert.equal(file.date,date);assert(!JSON.stringify(result).includes('"prepared"'),'作った時の合成のIDが残っている');
   const start=Date.parse(date+'T00:00:00+09:00');for(const row of result.rows)assert(row.event.at>=start&&row.event.at<start+86400000);
  }
 }
});
