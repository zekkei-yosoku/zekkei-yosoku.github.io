import './astronotes-core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);for(const [f,n] of [['astro','Astro'],['terrain','Terrain'],['refraction','Refraction'],['atmosphere','Atmosphere'],['tower-models','TowerModels']]){const m=require('./astronotes-'+f+'.js');globalThis['AstroNotes'+n]||=m;}
const A=require('./astronotes-align.js'),B=require('./astronotes-bodies.js'),C=require('./src/features/candidates/place-cards.js'),{photographability}=require('./src/features/candidates/generic-evaluator.js'),Composition=require('./src/features/candidates/composition.js');
const target=A.targetById('skytree'),DAY=86400000,first=Date.parse('2027-01-01T00:00:00+09:00');
// 里見公園の公開済みの立ち位置。輪郭はこの検査で決める。
const observer={latitude:35.7468907,longitude:139.8987804,elevation:20.66,eyeM:1.5,surface:0,evidence:0},g=A.geometryFrom(observer,target,{eyeM:1.5});
const profile=Array.from({length:126},(_,n)=>[n*5,n*5+5,-6-n*.12,6+n*.12]);
const cards=(sky,{places=1,borderline=false}={})=>C.create({format:1,preparedOn:'2026-12-28',target:{id:'skytree',latitude:target.latitude,longitude:target.longitude},profile,surfaces:[null],evidence:[{kind:'osm'}],regions:1,
 places:Array.from({length:places},()=>({borderline,sky:Array.from({length:61},(_,i)=>typeof sky==='function'?sky(i):sky),step:.05,azimuth:g.azimuth,angle:g.angle,distanceM:g.distanceKm*1000,
  row:{status:'model-visible',recommend:true,surfaceId:'s1',place:{name:'里見公園',latitude:observer.latitude,longitude:observer.longitude},quality:{visibility:'model-clear'},assumedObserver:observer}}))},{bodies:B,align:A,photographability});
// 今の計算の時間帯は2分30秒刻みの点の両端なので、本当の端はその1刻み外までありうる。
const STEP=150000;
const days=(c,body,n=365)=>Array.from({length:n},(_,i)=>first+i*DAY).map(start=>({start,r:c.answer({body,start})}));

test('the sun returns to one place in two runs of days a year, on the days the full solver finds',async()=>{
 const all=days(cards(-600),'sun'),hits=all.filter(d=>d.r.rows.length);let runs=0;all.forEach((d,i)=>{if(d.r.rows.length&&!all[i-1]?.r.rows.length)runs++;});assert.equal(runs,2);
 for(const {start,r} of all.filter((d,i)=>i%6===0||d.r.rows.length)){
  const plan={body:'sun',target,partId:'__whole',limb:'center',matchMode:'near',timeSpec:{kind:'day',at:start,timezone:'Asia/Tokyo'},at:start},solved=await Composition.opportunities(plan,{...observer},{align:A,bodies:B,yieldTask:async()=>{}});
  assert.equal(!!r.rows.length,!!solved.solutions.length,new Date(start).toISOString());
  if(r.rows.length){const e=r.rows[0].event,o=solved.solutions[0].event;assert(e.at>=o.timeInterval[0]-STEP&&e.at<=o.timeInterval[1]+STEP,new Date(e.at).toISOString());assert(Math.abs(e.toleranceAngleDeg-o.toleranceAngleDeg)<.001);assert.deepEqual(Object.keys(e).sort(),Object.keys(o).sort());}
 }
 assert(hits.length>10&&hits.length<60);
});
test('buildings above the path hide it, and an unread or borderline sky is left to the full search',()=>{
 const seen=days(cards(-600),'sun').filter(d=>d.r.rows.length).map(d=>d.start),at=start=>c=>c.answer({body:'sun',start});
 for(const start of seen.slice(3,-3)){
  assert.deepEqual(at(start)(cards(C.BLOCKED)).rows,[]);
  assert.equal(at(start)(cards(null)),null);
 }
 // 太陽の上の点のすぐ下に輪郭がある日は、確かとも無いとも言わない。
 let borderline=0;for(const start of seen)for(let sky=0;sky<8000;sky+=40)if(at(start)(cards(sky))===null){borderline++;break;}
 assert(borderline>0);
});
test('one narrow gap between buildings is not taken as a sure view',()=>{
 const start=days(cards(-600),'sun').find(d=>d.r.rows[0]?.event.intersects).start;
 for(let gap=0;gap<61;gap++){const r=cards(i=>i===gap?-600:C.BLOCKED).answer({body:'sun',start});assert(!r?.rows.length);}
});
test('the moon is found on every day the full solver finds it, through a year of midnights and both passes',async()=>{
 const c=cards(-600);
 for(const {start,r} of days(c,'moon').filter((d,i)=>i%5===0||d.r.rows.length)){
  const plan={body:'moon',target,partId:'__whole',limb:'center',matchMode:'near',timeSpec:{kind:'day',at:start,timezone:'Asia/Tokyo'},at:start},solved=await Composition.opportunities(plan,{...observer},{align:A,bodies:B,yieldTask:async()=>{}});
  if(solved.solutions.length)assert(r.rows.length>=1,new Date(start).toISOString());
  for(const row of r.rows)assert(row.event.at>=start&&row.event.at<start+DAY);
 }
});
test('a place that is hidden, out of the measured range or only ever borderline is told apart from one with no overlap',()=>{
 const start=days(cards(-600),'sun').find(d=>d.r.rows[0]?.event.intersects).start,q={body:'sun',start};
 const hidden=cards(C.BLOCKED).answer(q);assert.equal(hidden.counts.blocked,1);assert.equal(hidden.counts.noOverlap,0);
 const file={places:2},none=cards(-600,file).answer({body:'sun',start:Date.parse('2027-07-01T00:00:00+09:00')});assert.equal(none.counts.noOverlap,2);assert.equal(none.counts.blocked,0);
 assert.equal(cards(-600,{borderline:true}).answer(q),null);
});
test('refused rows are counted by their reason, and the row carries the values of its own time',()=>{
 const start=days(cards(-600),'moon').find(d=>d.r.rows.length).start,open=cards(-600),r=open.answer({body:'moon',start}),[row]=r.rows;
 assert(row.event.at>=start&&row.event.at<start+DAY);assert.equal(row.place.id,row.id);assert(row.id.startsWith('s1:35.7468907:139.8987804:20.66:'));assert.deepEqual(row.sourceEvidence,{kind:'osm'});assert.equal(r.canContinue,false);
 const refused=open.answer({body:'moon',start,accept:()=>'facilityClosed'});assert.equal(refused.rows.length,0);assert.equal(refused.counts.facilityClosed,1);
 // 最初に選ぶ時刻に入れなくても、同じ重なりの中の入れる時刻があれば、その時刻で出す。
 const [from,to]=row.event.timeInterval,opens=to-30000;assert(to-from>=60000&&row.event.at<opens);
 const later=open.answer({body:'moon',start,accept:q=>q.event.at>=opens||'facilityClosed'});assert.equal(later.rows.length,1);assert(later.rows[0].event.at>=opens&&later.rows[0].event.at<=to);assert.equal(later.counts.facilityClosed,undefined);assert.equal(later.counts.shown,1);
 assert.equal(C.create({format:9},{}),null);
});
