import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {createRequire} from 'node:module';
import {sourceHtml} from './tools/test-source.mjs';
const require=createRequire(import.meta.url);require('./astronotes-core.js');
const R=require('./src/features/candidates/recommend.js');
const read=f=>JSON.parse(fs.readFileSync(new URL('./data/'+f,import.meta.url),'utf8'));
const hours=read('candidate-facility-hours.json'),stations=read('candidate-stations.json'),aim=read('aim-viewpoints.json'),surveyed=read('candidate-surveyed-viewpoints.json');
const calendar=aim.places.find(p=>p.access?.holidayCalendar).access.holidayCalendar,options={calendar,validDays:hours.validDays};
const byId=n=>hours.facilities.find(f=>f.id==='AN20261107-'+String(n).padStart(3,'0')),at=(d,t)=>Date.parse(`${d}T${t}:00+09:00`),state=(n,d,t)=>R.openAt(byId(n),at(d,t),options).state;

test('床の高い調査済み地点はすべて利用時間の記録を持ち、出典・確認日・時刻の形が正しい',()=>{
 // 床の高い展望室と、床の標高を別に持つ橋・塔。いつでも通れる歩道橋と古墳の頂だけを除く。
 const always=['AN20261107-131','AN20261107-141'],need=surveyed.places.filter(p=>(p.eyeM>5||p.groundManual)&&!always.includes(p.id)).map(p=>p.id).sort();
 assert.deepEqual(hours.facilities.map(f=>f.id).sort(),need);
 for(const f of hours.facilities){
  assert.equal(f.name,surveyed.places.find(p=>p.id===f.id).name);assert.match(f.checkedOn,/^\d{4}-\d\d-\d\d$/);
  assert(f.sources.length&&f.sources.every(u=>/^https:\/\//.test(u)),f.id);assert(['free','paid'].includes(f.admission)&&['ok','no','conditional','unknown'].includes(f.tripod));
  if(f.status!=='confirmed'){assert.equal(f.status,'unconfirmed');assert(!f.hours&&f.note,f.id+' は時間を推測で持たない');continue;}
  for(const h of [...f.hours,...(f.special||[])])if(!h.unknown){for(const t of [h.open,h.close,h.lastEntry].filter(Boolean))assert.match(t,/^([01]\d|2[0-3]):[0-5]\d$/);
   assert(h.open<h.close&&(!h.lastEntry||h.lastEntry>h.open&&h.lastEntry<=h.close),f.id);}
  for(const r of [...(f.closed||[]),...(f.uncertain||[])])assert(r.from.length===r.to.length&&[5,10].includes(r.from.length),f.id);
 }
});
test('都庁・練馬は旧構図の判定と、通常日の1日ごと・時間ごとに一致する',()=>{
 const html=sourceHtml(),i=html.indexOf('function aimCandidateAccessible'),ctx={};vm.createContext(ctx);vm.runInContext(html.slice(i,html.indexOf('\n}\n',i)+2),ctx);
 for(const [n,id] of [[1,'tocho-south'],[2,'nerima-lookout']]){
  const place=aim.places.find(p=>p.id===id),special=new Set((byId(n).special||[]).map(s=>s.date));let days=0;
  for(let t=at('2026-12-27','00:00');t<at('2027-12-20','00:00');t+=86400000){
   const d=new Date(t+9*3600000).toISOString().slice(0,10);if(special.has(d))continue;days++;
   for(const time of ['08:59','09:00','09:30','16:00','21:29','21:30','22:00'])assert.equal(state(n,d,time)==='open',ctx.aimCandidateAccessible(place,at(d,time)),id+' '+d+' '+time);
  }
  assert(days>350);
 }
});
test('祝日で休みがずれる施設、第n曜日、季節と曜日の違い、工事の休みを区別する',()=>{
 // フジテレビ: 月曜休み、祝日の月曜は開いて翌平日が休み（公式の1月の休館日 4・12・18・21〜25日と一致）
 const closed=[];for(let d=4;d<=31;d++){const day='2027-01-'+String(d).padStart(2,'0');if(state(134,day,'12:00')==='closed')closed.push(d);}
 assert.deepEqual(closed,[4,12,18,21,22,23,24,25]);
 // 市川: 第1月曜（祝日なら直後の平日）と年末年始、工事
 assert.equal(state(17,'2027-01-04','17:00'),'closed');assert.equal(state(17,'2027-01-05','17:00'),'open');assert.equal(state(17,'2027-02-10','17:00'),'closed');assert.equal(state(17,'2027-03-17','17:00'),'open');
 assert.equal(state(17,'2027-05-03','17:00'),'open');assert.equal(state(17,'2027-05-06','17:00'),'closed','連休の後ろの平日まで送る');
 // 富士山世界遺産センター: 第3火曜、7・8月は18時まで
 assert.equal(state(146,'2027-07-20','12:00'),'closed');assert.equal(state(146,'2027-07-21','17:30'),'open');assert.equal(state(146,'2027-06-16','17:30'),'closed');
 // 牛久大仏: 3〜9月は平日17時、土日祝17時30分。10〜2月は16時30分
 assert.equal(state(137,'2027-04-05','17:10'),'closed');assert.equal(state(137,'2027-04-04','17:10'),'open');assert.equal(state(137,'2027-04-29','17:10'),'open');assert.equal(state(137,'2027-02-07','16:40'),'closed');
 // 越谷: 平日と第3日曜（10月は無い）
 assert.equal(state(15,'2027-01-17','10:00'),'open');assert.equal(state(15,'2027-01-10','10:00'),'closed');assert.equal(state(15,'2027-10-17','10:00'),'closed');assert.equal(state(15,'2027-11-21','15:30'),'closed');
 assert.equal(state(16,'2027-01-10','12:00'),'closed','長期休館');
 assert.equal(state(148,'2027-03-28','10:00'),'open','3月の最終日曜');assert.equal(state(148,'2027-03-21','10:00'),'closed');
});
test('確かめられない日は「要確認」にし、開いているとも閉まっているとも言わない',()=>{
 for(const n of [21,142,143,147,150])assert.equal(state(n,'2027-01-20','12:00'),'unknown');
 assert.equal(state(3,'2027-01-01','15:00'),'unknown','年末年始');assert.equal(state(6,'2027-02-11','16:00'),'unknown','祝日の時間が書かれていない');
 assert.equal(state(7,'2028-01-20','12:00'),'unknown','確認日から1年を過ぎた');assert.equal(R.openAt(byId(7),NaN,options).state,'unknown');assert.equal(R.openAt(null,at('2027-01-20','12:00'),options).state,'unknown');
 const old={...options,calendar:null};
 assert.equal(R.openAt(byId(1),at('2027-01-19','16:00'),old).state,'unknown','祝日表が無い年の定休日');
 assert.equal(R.openAt(byId(138),at('2027-01-20','09:40'),old).state,'unknown','平日と祝日で答えが違う');
 assert.equal(R.openAt(byId(7),at('2027-01-20','12:00'),old).state,'open','祝日に関係しない施設');
 // 祝日表の年の境目: 年末の定休日が祝日か分からなければ、ずれ得る先の日も要確認にする
 const only={years:[2028],dates:['2028-01-01','2028-01-10']};assert.equal(R.openAt({...byId(17),checkedOn:'2027-12-01',uncertain:[],closed:[]},at('2028-01-07','12:00'),{calendar:only}).state,'open');
 assert.equal(R.openAt({status:'confirmed',checkedOn:'2027-12-01',closedRules:[{weekday:5,onHoliday:'next-weekday'}],hours:[{open:'09:00',close:'17:00'}]},at('2028-01-04','12:00'),{calendar:only}).state,'unknown');
});
test('開館・閉館ちょうどと入場の締切の前後。締切後も先に入っていれば撮れるので、締切を文で示す',()=>{
 const d='2027-01-20';assert.deepEqual(['09:29','09:30','21:30','21:31','21:59','22:00'].map(t=>state(1,d,t)),['closed','open','open','open','open','closed']);
 assert.match(R.facilityText(byId(1),R.openAt(byId(1),at(d,'21:31'),options)),/^22:00まで（入場21:30まで）/);
 assert.match(R.facilityText(byId(2),R.openAt(byId(2),at(d,'12:00'),options)),/三脚は条件あり（混雑時は不可）/);
 assert.equal(state(102,'2027-01-20','18:00'),'closed');assert.equal(state(102,'2027-04-20','20:00'),'open');assert.equal(state(102,'2027-01-18','12:00'),'closed','第3月曜');
 assert.equal(state(103,'2027-12-07','12:00'),'closed','12月の第1火曜');assert.equal(state(140,'2027-01-20','12:00'),'closed');assert.equal(state(140,'2027-01-23','12:00'),'open');
});
test('利用時間を読めない間は、床の高い地点を要確認にし、地上の地点はそのまま使う',()=>{
 const e=(heightM,reference)=>({event:{at:at('2027-01-20','12:00')},sourceEvidence:{kind:'surveyed-viewpoint',sourceId:'AN20261107-102',heightM,reference}});
 assert.equal(R.facilityOf(e(1.5,'height-above-stated-floor')).opening.state,'unknown');assert.equal(R.facilityOf(e(200,'height-above-local-ground')).opening.state,'unknown');assert.equal(R.facilityOf(e(1.5,'height-above-local-ground')).opening,null);
 assert.equal(R.facilityOf(e(1.5,'height-above-stated-floor'),{hours,calendar}).opening.state,'open');assert.equal(R.facilityOf({event:{at:0}},{hours,calendar}).opening,null);
});
test('駅データは出典を持ち、収録範囲の端では「分からない」と答える',()=>{
 assert.match(stations.source,/OpenStreetMap contributors/);assert(stations.stations.length>2000);
 const near=R.nearestStation({latitude:35.68124,longitude:139.76712},stations);assert.equal(near.name,'東京');assert(near.km<.3);
 assert.equal(R.nearestStation({latitude:34.61,longitude:137.91},stations),null);assert.equal(R.nearestStation({latitude:43,longitude:141},stations),null);assert.equal(R.nearestStation({latitude:35,longitude:139},null),null);
});
const row=(o={})=>({event:{at:at('2027-01-20','17:00'),altitude:10},quality:{visibility:'model-clear',photographyClass:'normal',targetAngleDeg:12,composition:{visibleFraction:1,cleanSky:.8},...o.quality},...(o.row||{})});
const item=(lat,lon,km,o={})=>({row:row(o),km,position:{latitude:lat,longitude:lon},station:o.station===undefined?{name:'駅',km:.4}:o.station,opening:o.opening??null,facility:o.facility??null});
test('おすすめは似た場所を重ねず、足元しか見えない・見通し未確認・時間未確認の候補を入れない',()=>{
 const a=item(35.7,139.8,2),near=item(35.703,139.8,2),far=item(35.75,139.9,9),low=item(35.6,139.7,4,{quality:{composition:{visibleFraction:.2}}}),unseen=item(35.61,139.7,4,{quality:{visibility:'unknown'}}),
  dark=item(35.62,139.7,4,{quality:{photographyClass:'unfavorable'}}),unknown=item(35.63,139.7,4,{opening:{state:'unknown'}}),open=item(35.64,139.6,20,{opening:{state:'open'}});
 const picked=R.choose([a,near,far,low,unseen,dark,unknown,open]);
 assert.equal(picked.length,3);assert(picked.includes(a)!==picked.includes(near),'1km以内は片方だけ');assert(picked.includes(far)&&picked.includes(open));
 assert.deepEqual(R.choose([low,unseen,dark,unknown]),[],'足りなくても基準を緩めない');assert.deepEqual(R.choose([]),[]);
});
test('山は裾野が隠れて見える割合が1%でも、おすすめに入れて「全体が見える」とは言わない',()=>{
 const far={...item(35.63,139.38,62,{quality:{composition:{visibleFraction:.01,cleanSky:.9},targetAngleDeg:3},station:null}),mountain:true};
 assert.deepEqual(R.choose([far]),[far]);assert.deepEqual(R.choose([{...far,mountain:false}]),[]);assert.equal(R.advice(far).reason,'対象の横がすっきり開けている');
});
test('駅に近く見上げない場所を上に、同点なら元の順を保つ',()=>{
 const walk=item(35.7,139.8,2),remote=item(35.8,139.8,2,{station:{name:'遠',km:4}}),steep=item(35.9,139.8,2,{quality:{targetAngleDeg:70}}),same=item(36,139.8,2);
 assert.deepEqual(R.choose([remote,steep,walk,same]).slice(0,2),[walk,same]);
 const day=item(35.5,139.5,2,{quality:{photographyClass:'conditional'}});assert.equal(R.choose([day,walk])[0],walk,'昼の月は後ろ');
});
test('離れて大きな月を重ねる候補を上に、足元は離れた候補が無い時か、近くを選んだ時だけ出す',()=>{
 const shot=item(35.58,139.57,26,{quality:{targetAngleDeg:1.4,composition:{visibleFraction:.55,cleanSky:.8}},station:{name:'鷺沼',km:1.2}}),foot=item(35.71,139.81,.2,{quality:{targetAngleDeg:74}}),mid=item(35.7,139.7,5,{quality:{targetAngleDeg:7}});
 assert.deepEqual(R.choose([foot,mid,shot]),[shot,mid]);assert.deepEqual(R.choose([foot]),[foot]);assert.equal(R.choose([foot,mid].map(i=>({...i,closeWanted:true}))).length,2);
 assert.equal(R.advice(shot,'月').reason,'月が対象に対して大きく写る距離');const plain=item(35.58,139.57,8,{quality:{targetAngleDeg:20,composition:{visibleFraction:.4,skyScore:.5}}});assert(R.advice({...plain,station:null},'金星').reason,'理由の無いおすすめを作らない');assert.doesNotMatch(R.advice({...plain,mountain:true,station:null},'金星').reason,/半分以上/,'測っていない割合を理由にしない');
 assert.notEqual(R.advice(foot,'月').reason,'月が対象に対して大きく写る距離');
});
test('既定の距離の下限は、対象の高さを6°で見上げる距離。山と高さ不明は下限なし',()=>{
 const t=(groundM,...m)=>({groundM,parts:m.map(x=>({m:x}))});
 assert.equal(R.farMinM(t(2,350,636)),6000);assert.equal(R.farMinM(t(18,351)),3000);assert.equal(R.farMinM(t(0,3776),true),0);assert.equal(R.farMinM({}),0);assert.equal(R.farMinM(t(5)),0);
});
test('理由と注意は1つずつで、点数や徒歩の分数を言わない',()=>{
 const near=R.advice(item(35.7,139.8,1));assert.equal(near.reason,'駅から直線で約400m・対象が大きく写る');assert.equal(near.caution,'');
 assert.equal(R.advice(item(35.7,139.8,9,{station:{name:'上野',km:.42}})).reason,'上野駅から直線で約400m');
 const low=item(35.7,139.8,9);low.row.event.altitude=1.2;assert.equal(R.advice(low,'月').caution,'月が低く、雲や霞に弱い');
 const night=item(35.7,139.8,9);night.row.event.at=at('2027-01-20','02:00');assert.equal(R.advice(night).caution,'深夜・早朝。電車のない時間かもしれません');
 const f=byId(1),o=R.openAt(f,at('2027-01-20','17:00'),options);assert.equal(R.advice(item(35.69,139.69,9,{facility:f,opening:o})).caution,'22:00まで（入場21:30まで）・三脚不可');
 assert.equal(R.advice(item(35.69,139.69,9,{facility:byId(143),opening:{state:'unknown'}})).caution,'利用時間は要確認');
 assert.doesNotMatch(JSON.stringify([near,low,night]),/点|徒歩|分/);
});
test('おすすめの順番は、渡す一覧の並びで変わらない',()=>{
 const at=Date.parse('2026-11-24T16:00:00+09:00'),rows=[[35.60,139.60],[35.65,139.55],[35.55,139.50],[35.50,139.65],[35.70,139.45]].map(([lat,lon],i)=>item(lat,lon,20,{event:{at:at+i*60000,altitude:4}}));
 const order=list=>R.choose(list).map(i=>i.position.latitude);
 assert.deepEqual(order([...rows].reverse()),order(rows));assert.equal(order(rows).length,3);
});
test('川幅のある川では、川越しに対象を見る岸を同じ側の岸より上にする',()=>{
 const target={latitude:35.71,longitude:139.81},west={latitude:35.70,longitude:139.79},east={latitude:35.70,longitude:139.794},axis=[[139.792,35.69],[139.792,35.71]];
 const bank=(side,widthM=150,line=axis)=>({sourceEvidence:{riverBank:{river:'隅田川',side,axis:line,widthM}}});
 assert.equal(R.acrossRiver(bank(1),west,target),1);assert.equal(R.acrossRiver(bank(-1),east,target),-1);
 assert.equal(R.acrossRiver(bank(-1,150,[...axis].reverse()),west,target),1,'川の線の向きによらない');
 assert.equal(R.acrossRiver(bank(1,20),west,target),0,'狭い川');assert.equal(R.acrossRiver({},west,target),0);
 assert.equal(R.acrossRiver(bank(1),west,{latitude:35.80,longitude:139.793}),0,'川に沿って見る');
 assert.equal(R.acrossRiver(bank(1),west,{latitude:35.70,longitude:139.7915}),0,'対象が川の手前の岸にある');
 const same=item(35.70,139.794,3),across=item(35.70,139.79,3);same.across=-1;across.across=1;
 assert.equal(R.choose([same,across])[0],across);assert.match(R.advice(across,'金星').reason,/川越し/);assert.deepEqual(R.choose([same]),[same],'同じ側しか無ければ残す');
});
