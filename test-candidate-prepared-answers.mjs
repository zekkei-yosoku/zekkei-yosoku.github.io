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
const row={id:'a',place:{name:'川沿い'},event:{at:at+5}},file={format:1};
function source({rules='r1',indexRules='r1',bytes=null,answer=()=>({rows:[row],preparedOn:'2026-12-28',canContinue:false,counts:{checked:5},coverage:{regions:3}}),fetchImpl=null,...more}={}){
 const good=gzipSync(JSON.stringify(file)),read=[],asked=[];
 const index={format:P.FORMAT,rules:indexRules,targets:{skytree:{hash:sha(good).slice(0,16),keys:{sun:P.conditions(requestKey(plan({owner:'maker'}))).key}}}};
 return {read,asked,answers:P.create({rules,load:async()=>index,open:()=>({answer:q=>{asked.push(q);return answer(q);}}),fetchImpl:fetchImpl||(async url=>{read.push(url);return new Response(bytes||good);}),...more})};
}

test('the standard search is answered for any day, reading the cards once',async()=>{
 const {answers,read,asked}=source(),engine=createGenericSearch({provider:{},evaluate:()=>null,bodies:{}});
 for(const day of [at,Date.parse('2031-08-02T00:00:00+09:00')]){
  const p=plan({timeSpec:{kind:'day',at:day,timezone:'Asia/Tokyo'}}),key=requestKey(p),saved=await answers.find(key);
  assert.equal(saved.requestKey,key);assert.equal(saved.rows[0].requestKey,key);assert.equal(asked.at(-1).start,day);assert.equal(asked.at(-1).body,'sun');
  assert.equal(engine.prime(p,saved),true);assert.equal(engine.cached(p).rows.length,1);
 }
 assert.equal(read.length,1);assert.match(read[0],/candidate-places\/skytree\.json\.gz\?v=/);
});
test('any other condition or time range is searched as before, without reading the cards',async()=>{
 for(const other of [{minDistanceM:0},{body:'moon'},{matchMode:'limb'},{includeRoads:true},{lens:{mode:'evaluate',focal:200}},{atmosphere:'[{"mode":"manual"}]'},{target:{id:'skytree',latitude:35.72,longitude:139.81}},{target:{id:'fuji'}},
  {timeSpec:{kind:'window',start:at,end:at+3600000}},{timeSpec:{kind:'instant',at}},{pointNight:true},{seedBand:{key:'x'}}]){
  const {answers,read}=source();assert.equal(await answers.find(requestKey(plan(other))),null,JSON.stringify(other));assert.equal(read.length,0);
 }
});
test('cards made with other search rules are not used, and a day they cannot settle is searched',async()=>{
 const old=source({indexRules:'old'});assert.equal(await old.answers.find(requestKey(plan())),null);assert.equal(old.read.length,0);
 assert.equal(await source({rules:'',indexRules:''}).answers.find(requestKey(plan())),null);
 assert.equal(await source({answer:()=>null}).answers.find(requestKey(plan())),null);
});
test('a target answered day by day reads the file of its day, and only inside the days made',async()=>{
 const day={format:P.FORMAT,preparedOn:'2026-12-29',body:'sun',start:at,result:{rows:[row],counts:{checked:9},coverage:{regions:3}}},bytes=gzipSync(JSON.stringify(day)),read=[],hash=sha(bytes).slice(0,16);
 const make=(entry={},accept=()=>true)=>P.create({rules:'r1',open:()=>{throw Error('カードとして開かない');},load:async()=>({format:P.FORMAT,rules:'r1',targets:{skytree:{first:at-86400000,days:{sun:[null,hash,hash]},keys:{sun:P.conditions(requestKey(plan())).key},...entry}}}),fetchImpl:async url=>{read.push(url);return new Response(bytes);}});
 const on=d=>requestKey(plan({timeSpec:{kind:'day',at:at+d*86400000,timezone:'Asia/Tokyo'}}));
 const got=await make().find(on(0));assert.equal(got.rows[0].requestKey,on(0));assert.equal(got.preparedOn,'2026-12-29');assert.equal(read[0],'data/candidate-places/skytree/sun-2027-01-15.json.gz?v='+hash);
 // 作れなかった日・期限の先・前は読まずに、今までの検索へ回す。
 for(const d of [-1,-2,2,400])assert.equal(await make().find(on(d)),null);assert.equal(read.length,1);
 // 別の日の中身、今は入れない候補は使わない。
 assert.equal(await make().find(on(1)),null);assert.equal(await make().find(on(0),null,()=>'facilityClosed'),null);
});
test('damaged cards are refused, late ones are given up, and a cancelled search stops reading',async()=>{
 await assert.rejects(source({bytes:gzipSync('{}')}).answers.find(requestKey(plan())),/place-cards-version/);
 await assert.rejects(source({open:()=>null}).answers.find(requestKey(plan())),/place-cards-format/);
 let stopped=0;const never=(u,{signal})=>new Promise((_,no)=>signal.addEventListener('abort',()=>{stopped++;no(Error('aborted'));}));
 assert.equal(await source({fetchImpl:never,timeoutMs:20}).answers.find(requestKey(plan())),null);assert.equal(stopped,1);
 const own=new AbortController(),job=source({fetchImpl:never}).answers.find(requestKey(plan()),own.signal);setTimeout(()=>own.abort(),5);assert.equal(await job,null);assert.equal(stopped,2);
 // 索引を待っている間の取消も、すぐ終わる。
 const other=new AbortController(),slow=P.create({rules:'r1',load:()=>new Promise(()=>{}),open:()=>null}).find(requestKey(plan()),other.signal);setTimeout(()=>other.abort(),5);assert.equal(await slow,null);
 // 営業時間を読めない時は、施設が開いているか分からないので答えない。
 await assert.rejects(source().answers.find(requestKey(plan()),null,()=>true,async()=>{throw Error('place-cards-advice');}),/advice/);
});
test('the delivered cards match their index and the current search rules',()=>{
 const dir='data/candidate-places/',index=JSON.parse(fs.readFileSync(dir+'index.json','utf8'));
 assert.equal(index.rules,searchRules(),'検索の規則かデータが変わった。候補の選び方・計算・地図データの変更なら node tools/build-candidate-places.cjs で作り直す。答えが変わるはずのない整理だけ --verify-only（抜き取りで確かめ、正しければ版だけ更新）');
 for(const [id,t] of Object.entries(index.targets))if(!t.days)assert.equal(t.measured,sha(fs.readFileSync('tools/build-candidate-places.cjs','utf8').split('// ---- ')[1]).slice(0,16),id+': 空の測り方が変わった。node tools/build-candidate-places.cjs で作り直す');
 // 標準の条件をすぐ出す対象。
 const TARGETS=['azabudai-hills','cinderella','fuji','kabukicho-tower','shibuya-sky','skytree','tinkerbell','tocho-building','tokyotower','tower-terror'];
 assert.deepEqual(Object.keys(index.targets).sort(),TARGETS);for(const t of Object.values(index.targets))assert.deepEqual(Object.keys(t.keys).sort(),['moon','sun']);
 assert.deepEqual(Object.keys(index.targets).sort(),fs.readdirSync(dir).filter(n=>n!=='index.json').map(n=>n.replace(/\.json\.gz$/,'')).sort());
 for(const [id,{hash,keys,days,first}] of Object.entries(index.targets)){
  // 立つ場所が日ごとに動く富士山は、1日1ファイル。索引に無いファイルも、無いのに載っている日も残さない。
  if(days){
   const names=[];
   for(const body of ['sun','moon']){
    assert.equal(JSON.parse(keys[body])[2].id,id);
    days[body].forEach((h,n)=>{
     if(!h)return;const start=first+n*86400000,name=body+'-'+new Date(start+9*3600000).toISOString().slice(0,10)+'.json.gz',bytes=fs.readFileSync(dir+id+'/'+name);names.push(name);
     assert(sha(bytes).startsWith(h),name);const file=JSON.parse(gunzipSync(bytes));assert(P.dayCards(file)?.answer({body,start}),name+' が使えない');assert(!JSON.stringify(file).includes('"prepared"'),'作った時の合成のIDが残っている');
    });
   }
   assert.deepEqual(fs.readdirSync(dir+id).sort(),names.sort());continue;
  }
  const bytes=fs.readFileSync(dir+id+'.json.gz'),cards=JSON.parse(gunzipSync(bytes));assert(sha(bytes).startsWith(hash),id);assert.equal(cards.target.id,id);assert.deepEqual(cards.keys,keys);
  for(const [body,key] of Object.entries(keys)){const parts=JSON.parse(key);assert.equal(parts[0],'');assert.equal(parts[1],body);assert.equal(parts[2].id,id);}
  assert(!JSON.stringify(cards).includes('"prepared"'),'作った時の合成のIDが残っている');
  for(const p of cards.places){assert(p.sky.length%2===1);assert(p.sky.every(v=>v===null||Number.isInteger(v)));assert(p.borderline||p.row.recommend===true&&['viewpoint','plaza','park','riverbank'].includes(p.row.placeKind));assert(p.row.assumedObserver.surface in cards.surfaces&&p.row.assumedObserver.evidence in cards.evidence);}
  // 先に確かめた日: 場所の番号がカードの中にあり、候補の時刻はその日のうち、数は確かめた場所を超えない。
  for(const body of ['sun','moon'])for(const [day,{doubtful,unverified,hits}] of Object.entries(cards.settled[body])){
   assert(Number.isInteger(+day)&&+day>=0&&doubtful.length&&doubtful.every(n=>n in cards.places));const placed=new Set(hits.map(h=>h[0]));
   assert([...placed].every(n=>doubtful.includes(n))&&placed.size+unverified<=doubtful.length&&hits.every(([,at,from,to])=>from<=at&&at<=to&&at>=0&&at<86400));
  }
 }
});
