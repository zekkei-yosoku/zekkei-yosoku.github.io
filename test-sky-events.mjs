import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';

const require=createRequire(import.meta.url),engine=require('./vendor/astronomy-engine-2.1.19.min.js');
const DAY=86400000,MIN=60000,point={latitude:35.68,longitude:139.76,elevation:0};
const fromMs=Date.parse('2026-12-01T00:00:00+09:00'),toMs=fromMs+31*DAY;
const files=['astronotes-core.js','astronotes-home-time.js','astronotes-astro.js','astronotes-bodies.js','astronotes-lunar-names.js','experiments/moon-map/astronotes-almanac-dashboard.js'];
const code=files.map(file=>readFileSync(new URL(file,import.meta.url),'utf8'));
function context(){const c={Date,performance,setTimeout,Astronomy:engine};vm.createContext(c);for(const src of code)vm.runInContext(src,c);return c;}
function run(c,more={}){return c.AstroNotesAlmanacDashboard.skyEvents({point,fromMs,toMs,kinds:['moon','planet','meteor'],...more});}
const separation=(a,b)=>{const r=Math.PI/180;return Math.acos(Math.max(-1,Math.min(1,Math.sin(a.altitude*r)*Math.sin(b.altitude*r)+Math.cos(a.altitude*r)*Math.cos(b.altitude*r)*Math.cos((a.azimuth-b.azimuth)*r))))/r;};

test('phase instants match the independent engine and local calendar across New Year',async()=>{
 const c=context(),r=await run(c,{toMs:fromMs+62*DAY,kinds:['moon']});
 const phases=r.events.filter(e=>e.kind==='moon');assert.ok(phases.length>=8);
 for(const e of phases){
  const angle={'新月':0,'上弦の月':90,'満月':180,'下弦の月':270}[e.title],reference=engine.SearchMoonPhase(angle,new Date(e.at-DAY),2);
  assert.ok(Math.abs(reference.date.getTime()-e.at)<120000,e.title);
  const y=new Date(e.at).getFullYear(),existing=c.AstroNotesLunarNames.calendar(y,c.AstroNotesAstro).events.find(q=>Math.abs(q.at-e.at)<1000);
  assert.ok(existing,'same numerical phase contract');assert.equal(e.atLabel,'満ち欠けの瞬間');
  if(angle===0)assert.equal(e.preview,undefined);
 }
 assert.equal(new Set(r.events.map(e=>e.id)).size,r.events.length);
 const boundary=phases[2].at;
 const left=await run(c,{fromMs:boundary-DAY,toMs:boundary,kinds:['moon']}),right=await run(c,{fromMs:boundary,toMs:boundary+DAY,kinds:['moon']});
 assert.ok(!left.events.some(e=>e.id===phases[2].id));assert.ok(right.events.some(e=>e.id===phases[2].id));
});

test('approach and tonight windows really satisfy their local altitude and darkness predicates',async()=>{
 const c=context(),r=await run(c),A=c.AstroNotesAstro,B=c.AstroNotesBodies;
 assert.equal(r.status,'ready');assert.ok(r.events.some(e=>e.title==='月と金星が近づく'));
 for(const e of r.events.filter(e=>e.kind==='planet')){
  const at=e.preview.at,moon=B.state('moon',at,point,{refraction:false}),planet=B.state(e.body,at,point,{refraction:false});
  assert.ok(moon.altitude>=10);assert.ok(planet.altitude>=10);assert.ok(A.sun(at,point).geometricAltitude<=-6);assert.ok(separation(moon,planet)<=8);
  assert.ok(e.at<=at&&at<=e.endAt);assert.equal(e.atLabel,'観察の目安');
 }
 assert.ok(r.tonight.items.some(e=>e.body==='saturn'));
 for(const e of r.tonight.items)for(const w of e.windows){const at=(w.start+w.end)/2;assert.ok(B.state(e.body,at,point,{refraction:false}).altitude>=10);assert.ok(A.sun(at,point).geometricAltitude<=-6);}
 assert.ok(!r.events.some(e=>e.title==='土星'),'daily planets are not special dated events');
 const other=await run(c,{point:{latitude:51.5,longitude:-.12},kinds:['moon']});
 assert.notEqual(other.tonight.items.find(e=>e.body==='saturn').at,r.tonight.items.find(e=>e.body==='saturn').at,'selected location changes observation windows');
 const partial=await run(c,{fromMs:fromMs+3*DAY,toMs:fromMs+10*DAY,kinds:['planet']});
 assert.deepEqual(partial.events.map(e=>e.id),r.events.filter(e=>e.kind==='planet'&&e.endAt>fromMs+3*DAY&&e.at<fromMs+10*DAY).map(e=>e.id));
});

test('meteor peaks stay year-specific and distinct from Tokyo observing reference times',async()=>{
 const c=context(),r=await run(c,{toMs:fromMs+62*DAY,kinds:['meteor']});
 assert.equal(r.events.length,2);
 const gem=r.events.find(e=>e.id==='geminids-2026'),quad=r.events.find(e=>e.id==='quadrantids-2027');
 assert.equal(gem.at,Date.parse('2026-12-14T23:00:00+09:00'));assert.equal(quad.at,Date.parse('2027-01-04T12:00:00+09:00'));
 for(const e of r.events){assert.equal(e.atLabel,'活動の極大予想');assert.notEqual(e.at,e.referenceAt);assert.match(e.source,/^https:\/\/www\.nao\.ac\.jp\/astro\/sky\//);assert.match(e.details.join(' '),/東京付近/);assert.match(e.details.join(' '),/選択地点/);assert.equal(e.preview,undefined);}
 assert.ok(r.issues.some(i=>i.kind==='meteor'&&/未収録/.test(i.message)));
 const later=await run(c,{fromMs:Date.parse('2028-12-01T00:00:00Z'),toMs:Date.parse('2029-01-10T00:00:00Z'),kinds:['meteor']});assert.equal(later.events.length,0);assert.ok(later.issues.some(i=>i.kind==='meteor'));
});

test('ISS uses visible intervals, rejects stale/incomplete predictions, and distinguishes failed fetches',async()=>{
 const c=context(),at=fromMs+18*3600000;
 const visible={start:{at,azimuth:270},max:{at:at+2*MIN,elevation:77},end:{at:at+4*MIN,azimuth:90},entersShadow:true};
 const issProvider=async()=>({tleEpochMs:fromMs,validUntilMs:fromMs+7*DAY,passes:[{max:{at:at+2*MIN},visible},{visible:null},{visible:{...visible,start:{at:fromMs+9*DAY,azimuth:270},end:{at:fromMs+9*DAY+MIN,azimuth:90}}},{visible:{start:{at}}}]});
 const r=await run(c,{kinds:['iss'],issProvider});assert.equal(r.events.length,1);const e=r.events[0];assert.equal(e.at,visible.start.at);assert.equal(e.preview.at,visible.max.at);assert.equal(e.endAt,visible.end.at);assert.match(e.details.join(' '),/地球の影/);assert.equal(r.status,'partial');
 assert.ok(r.issues.some(i=>/有効期間外/.test(i.message)));assert.ok(r.issues.some(i=>/不完全/.test(i.message)));
 const failed=await run(c,{kinds:['iss'],issProvider:async()=>{throw Error('network');}});assert.equal(failed.events.length,0);assert.equal(failed.status,'partial');assert.ok(failed.issues.some(i=>i.kind==='iss'&&i.retryable));
 const absent=await run(c,{kinds:['iss']});assert.ok(absent.issues.some(i=>/未取得/.test(i.message)));
});

test('slow ISS I/O does not withhold other events; final snapshots do not mutate the earlier one',async()=>{
 const c=context();let release,first,signal;
 const ready=new Promise(resolve=>{signal=resolve;});
 const pending=run(c,{kinds:['moon','iss'],issProvider:()=>new Promise(resolve=>{release=resolve;}),onUpdate:snapshot=>{first=snapshot;signal();}});
 await ready;assert.ok(first.events.some(e=>e.kind==='moon'));assert.equal(first.loading,true);
 const before=JSON.stringify(first.events);release({tleEpochMs:fromMs,validUntilMs:fromMs+7*DAY,passes:[]});const final=await pending;
 assert.equal(JSON.stringify(first.events),before);assert.ok(final.events.length>0);assert.equal(final.loading,undefined);
});

test('ISS coverage refusal preserves its reason without suggesting a failed network retry',async()=>{
 const c=context(),coverage='ISSの予報は現在から7日先までです。';
 const r=await run(c,{kinds:['moon','iss'],issProvider:async()=>({passes:[],tleEpochMs:null,validUntilMs:fromMs+7*DAY,issues:[coverage]})});
 assert.equal(r.status,'partial');assert.ok(r.events.some(e=>e.kind==='moon'));assert.equal(r.events.filter(e=>e.kind==='iss').length,0);
 const issue=r.issues.find(i=>i.kind==='iss');assert.equal(issue.message,coverage);assert.equal(issue.retryable,false);
 assert.ok(!r.issues.some(i=>/取得できません/.test(i.message)));
 const invalid=await run(c,{kinds:['iss'],issProvider:async()=>({passes:[],tleEpochMs:null,validUntilMs:fromMs+7*DAY,issues:[]})});
 assert.ok(invalid.issues.some(i=>i.kind==='iss'&&i.retryable),'missing data alone is still a failure');
});

test('cancellation cooperatively stops the calculation and suppresses later snapshots',async()=>{
 const c=context();let current=true,updates=0,yields=0;
 await assert.rejects(run(c,{toMs:fromMs+90*DAY,isCurrent:()=>current,yieldTask:async()=>{yields++;current=false;},onUpdate:()=>updates++}),{name:'AbortError'});
 assert.ok(yields>0);assert.equal(updates,0);
 await assert.rejects(run(c,{isCurrent:()=>false}),{name:'AbortError'});
});

test('invalid/missing inputs stay errors or partial; polar daylight is an actual empty observing result',async()=>{
 const c=context(),invalid=await run(c,{point:{latitude:NaN,longitude:0}});assert.equal(invalid.status,'error');assert.equal(invalid.events.length,0);
 assert.equal((await run(c,{toMs:fromMs+94*DAY})).status,'error');
 c.AstroNotesBodies={ensure:async()=>{throw Error('offline');}};const missing=await run(c,{kinds:['moon','planet']});assert.equal(missing.status,'partial');assert.ok(missing.events.some(e=>e.kind==='moon'));assert.ok(missing.issues.some(e=>e.kind==='planet'&&e.retryable));
 const polar=await run(context(),{point:{latitude:78,longitude:15},fromMs:Date.parse('2026-06-21T00:00:00Z'),toMs:Date.parse('2026-06-22T00:00:00Z'),kinds:['moon']});assert.equal(polar.status,'ready');assert.equal(polar.tonight.items.length,0);
});

test('night interval follows HomeTime civil days across DST rather than hardcoded JST or 24 hours',async()=>{
 const previous=process.env.TZ;try{
  process.env.TZ='America/Los_Angeles';const c=context(),start=Date.parse('2026-03-07T00:00:00-08:00');
  const r=await run(c,{fromMs:start,toMs:start+2*DAY,dayMs:start,kinds:['moon']});
  assert.equal(r.tonight.fromMs,Date.parse('2026-03-07T12:00:00-08:00'));assert.equal(r.tonight.toMs,Date.parse('2026-03-08T12:00:00-07:00'));assert.equal(r.tonight.toMs-r.tonight.fromMs,23*3600000);
 }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
