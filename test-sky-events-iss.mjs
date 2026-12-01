import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';

const source=readFileSync('experiments/moon-map/src/features/satellites/controller.js','utf8');
const provider=source.slice(source.indexOf('let skyEventIssTleFlight'),source.indexOf('// Navigation owns the route'));
const opener=source.slice(source.indexOf('let issOpenFlight'),source.indexOf('\nfunction issCenterSearch'));
const now=Date.parse('2026-12-01T08:00:00+09:00'),day=86400000;
const freshTle={catnr:25544,epochMs:now-3600000};
const require=createRequire(import.meta.url),library=require('./astronotes-library.js');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=()=>new Promise(setImmediate);
const pass=(start,max,end)=>({visible:{start:{at:start},max:{at:max},end:{at:end}}});
function setup({tle=freshTle,passes=[],loadTle,predict}={}){
 const calls=[];
 const api=runInNewContext(provider+'\n({loadSkyEventIss})',{
   Date:class extends Date {static now(){return now;}},Promise,Number,Math,Error,
   issLoadTle:async catnr=>{calls.push({catnr});return loadTle?loadTle():tle;},issLoadSat:async()=>({}),
   AstroNotesISS:{passesAsync:async(_sat,_tle,options,control)=>{calls.push({options,control});return predict?predict(options,control):passes;}}
 });
 return {...api,calls};
}
const input={point:{latitude:35.68,longitude:139.76,elevation:12},fromMs:now-day,toMs:now+30*day};

test('home ISS provider limits real passes to the orbit-valid future interval',async()=>{
 const visible=pass(now+1000,now+3000,now+5000);
 const outside=pass(now+8*day,now+8*day+2000,now+8*day+5000);
 const api=setup({passes:[visible,{visible:null},outside]});
 const result=await api.loadSkyEventIss(input);
 assert.equal(result.passes.length,1);
 assert.equal(result.passes[0],visible);
 assert.equal(api.calls[0].catnr,25544);
 const options=api.calls.find(c=>c.options).options;
 assert.equal(options.fromMs,now);
 assert.equal(options.minEl,10);
 assert.equal(options.observer.elevation,12);
 assert.ok(options.hours<=168);
 assert.equal(result.validUntilMs,now-3600000+7*day);
 assert.ok(result.issues.length>0);
});

test('ongoing passes keep original timing but no maximum or ending exceeds either upper boundary',async()=>{
 for(const end of [freshTle.epochMs+7*day,now+day]){
  const ongoing=pass(now-60000,now-30000,now+1000),complete=pass(end-60000,end-30000,end);
  const api=setup({passes:[ongoing,complete,pass(now-60000,now-30000,now),
   pass(end-60000,end-30000,end+1000),pass(end-60000,end+1000,end+60000)]});
  const result=await api.loadSkyEventIss({...input,toMs:end});
  assert.equal(result.passes.length,2);
  assert.equal(result.passes[0],ongoing,'a currently visible pass is not clipped or given a new maximum');
  assert.equal(result.passes[1],complete);
  assert(result.passes.every(p=>p.visible.max.at<=result.validUntilMs&&p.visible.end.at<=result.validUntilMs));
 }
});

test('unavailable and stale orbit data never become a successful empty list',async()=>{
 for(const tle of [null,{catnr:25544,epochMs:NaN},{catnr:25544,epochMs:now-8*day},{catnr:48274,epochMs:now}]){
  const api=setup({tle});
  await assert.rejects(api.loadSkyEventIss(input));
  assert.equal(api.calls.filter(c=>c.options).length,0);
 }
});

test('out-of-range ISS dates are explicitly unavailable without fetching',async()=>{
 const api=setup();
 const result=await api.loadSkyEventIss({...input,fromMs:now+10*day,toMs:now+11*day});
 assert.equal(result.passes.length,0);
 assert.ok(result.issues[0].includes('7日'));
 assert.equal(api.calls.length,0);
});

test('cancelling one request during shared TLE loading does not cancel the other observer',async()=>{
 const load=deferred(),visible=pass(now+1000,now+3000,now+5000);
 const api=setup({loadTle:()=>load.promise,passes:[visible]});let current=true;
 const first=api.loadSkyEventIss({...input,isCurrent:()=>current});
 const second=api.loadSkyEventIss({...input,point:{latitude:36,longitude:140}});
 current=false;const cancelled=assert.rejects(first,{name:'AbortError'});load.resolve(freshTle);
 await cancelled;assert.equal((await second).passes[0],visible);
 assert.equal(api.calls.filter(c=>c.catnr).length,1,'both requests share the network flight');
 assert.equal(api.calls.filter(c=>c.options).length,1,'the cancelled observer never starts calculation');
 assert.equal(api.calls.find(c=>c.options).options.observer.latitude,36);
});

test('a failed shared load can be retried and a cancelled calculation never publishes its late rows',async()=>{
 let attempts=0;const api=setup({loadTle:async()=>{if(++attempts===1)throw Error('offline');return freshTle;}});
 await assert.rejects(api.loadSkyEventIss(input),/offline/);
 assert.equal((await api.loadSkyEventIss(input)).passes.length,0);assert.equal(attempts,2);
 const calculation=deferred();let current=true;
 const late=setup({predict:()=>calculation.promise}),pending=late.loadSkyEventIss({...input,isCurrent:()=>current});
 await tick();current=false;const cancelled=assert.rejects(pending,{name:'AbortError'});
 calculation.resolve([pass(now+1000,now+3000,now+5000)]);await cancelled;
 assert.equal(late.calls.find(c=>c.control).control.isCurrent(),false);
});

function setupOpen({loadTle=async()=>freshTle,allowed=true}={}){
 const apply=deferred(),frames=[],calls=[],routes=[];
 const iss={seq:library.gate(),catnr:48274,body:'moon',from:{latitude:34,longitude:135}},issUi={at:now,state:'ready',orbit:[1]};
 const viewState={iss:false},permission={allowed};let api;
 const context={Number,Math,Error,Promise,iss,issUi,viewState,
  toolAllowed:()=>permission.allowed,issLoadSat:async()=>({}),issLoadTle:loadTle,
  issSyncTime:()=>calls.push('time'),requestAnimationFrame:f=>frames.push(f),
  IssMap:{open:(point,zoom)=>calls.push({point,zoom}),redraw:()=>calls.push('redraw')},
  navigationHistory:{pushRoute:route=>{routes.push(route);viewState.iss=true;if(permission.allowed){iss.seq.next();api.setFlight(apply.promise);}}}};
 api=runInNewContext(opener+'\n({openSkyEventIss,setFlight:p=>issOpenFlight=p})',context);
 return {...api,iss,issUi,viewState,permission,calls,routes,frames,
  finish(){issUi.state='orbit';issUi.orbit=[1];apply.resolve();}};
}
const openInput={point:{latitude:35.68,longitude:139.76,name:'東京'},at:now+3600000};

test('ISS map entry preserves the requested point and time and uses the normal permission route',async()=>{
 const api=setupOpen(),pending=api.openSkyEventIss(openInput);await tick();api.finish();
 assert.equal(await pending,true);assert.equal(api.issUi.at,openInput.at);assert.equal(api.iss.catnr,25544);
 assert.equal(api.iss.body,null);assert.equal(api.routes[0],'#/iss');
 api.frames.forEach(f=>f());const centered=api.calls.find(c=>typeof c==='object');
 assert.equal(centered.point.latitude,openInput.point.latitude);assert.equal(centered.zoom,4);
 const denied=setupOpen({allowed:false,loadTle:async()=>{throw Error('must not fetch');}});
 assert.equal(await denied.openSkyEventIss(openInput),true);
 assert.equal(denied.routes[0],'#/iss');assert.equal(denied.iss.catnr,48274);assert.equal(denied.issUi.at,now);
});

test('ISS map entry rejects malformed TLE and drops requests invalidated during network loading',async()=>{
 const malformed=setupOpen({loadTle:async()=>({...freshTle,epochMs:NaN})});
 await assert.rejects(malformed.openSkyEventIss(openInput));assert.equal(malformed.routes.length,0);assert.equal(malformed.iss.catnr,48274);
 for(const change of ['caller','permission','selection']){
  const load=deferred(),api=setupOpen({loadTle:()=>load.promise});let current=true;
  const pending=api.openSkyEventIss({...openInput,isCurrent:()=>current});
  if(change==='caller')current=false;else if(change==='permission')api.permission.allowed=false;else api.iss.seq.next();
  load.resolve(freshTle);assert.equal(await pending,false,change);assert.equal(api.routes.length,0);assert.equal(api.iss.catnr,48274);
 }
});

test('new satellite selection and time scrubbing win over a pending ISS map entry',async()=>{
 for(const change of ['sequence','satellite','body','point','time','leave','permission','caller']){
  const api=setupOpen();let current=true;
  const pending=api.openSkyEventIss({...openInput,isCurrent:()=>current});await tick();
  if(change==='sequence')api.iss.seq.next();
  if(change==='satellite')api.iss.catnr=48274;
  if(change==='body')api.iss.body='moon';
  if(change==='point')api.iss.from={latitude:36,longitude:140};
  if(change==='time')api.issUi.at=now+7200000;
  if(change==='leave')api.viewState.iss=false;
  if(change==='permission')api.permission.allowed=false;
  if(change==='caller')current=false;
  api.finish();assert.equal(await pending,false,change);assert.equal(api.calls.length,0,change);assert.equal(api.frames.length,0,change);
  if(change==='time')assert.equal(api.issUi.at,now+7200000);
 }
});

test('the deferred map frame also respects a newer time or selection',async()=>{
 for(const change of ['time','sequence','permission']){
  const api=setupOpen(),pending=api.openSkyEventIss(openInput);await tick();api.finish();assert.equal(await pending,true);
  if(change==='time')api.issUi.at=now+7200000;
  if(change==='sequence')api.iss.seq.next();
  if(change==='permission')api.permission.allowed=false;
  api.frames.forEach(f=>f());assert.deepEqual(api.calls,['time'],change);
 }
});

test('a later map entry supersedes an older network response',async()=>{
 const first=deferred();let count=0;const api=setupOpen({loadTle:()=>++count===1?first.promise:Promise.resolve(freshTle)});
 const old=api.openSkyEventIss(openInput),latest=api.openSkyEventIss({...openInput,at:now+7200000});
 await tick();api.finish();assert.equal(await latest,true);
 first.resolve(freshTle);assert.equal(await old,false);assert.equal(api.issUi.at,now+7200000);assert.equal(api.routes.length,1);
});

test('trial visible intervals obey darkness at both dusk and dawn, including every returned sample',async()=>{
 const A=require('./astronotes-astro.js'),context={AstroNotesAstro:A,Date,performance,setTimeout};
 runInNewContext(readFileSync('experiments/moon-map/astronotes-iss.js','utf8'),context);const I=context.AstroNotesISS;
 const io=await import('./vendor/satellite/io.js'),pr=await import('./vendor/satellite/propagation.js'),tr=await import('./vendor/satellite/transforms.js');
 const sat={twoline2satrec:io.twoline2satrec,propagate:pr.propagate,gstime:pr.gstime,eciToEcf:tr.eciToEcf,ecfToLookAngles:tr.ecfToLookAngles};
 const tle=I.parseTle(readFileSync('fixtures/iss-20260929.tle','utf8'));
 // Fixed SGP4 cases: the old highest-point shortcut admitted a -5.8835° dusk
 // start and a -5.9718° dawn end even though the threshold is -6°.
 for(const {observer,at} of [
  {observer:{latitude:20,longitude:-20,elevation:0},at:1790796669959},
  {observer:{latitude:-60,longitude:-150,elevation:0},at:1790692909711}
 ]){
  const options={observer,fromMs:at-900000,hours:.5};
  const sync=I.passes(sat,tle,options),rows=await I.passesAsync(sat,tle,options);
  assert.equal(JSON.stringify(rows),JSON.stringify(sync),'cooperative and synchronous passes agree');
  const row=rows.find(p=>Math.abs(p.max.at-at)<1000);assert(row?.visible,'the twilight pass remains observable');
  const eligible=row.path.filter(q=>q.lit&&q.elevation>=I.VISIBLE_MIN_EL&&A.sun(q.at,observer).apparentAltitude<=I.DARK_SUN_ALT);
  assert.equal(row.visible.start.at,eligible[0].at);assert.equal(row.visible.end.at,eligible.at(-1).at);
  assert.equal(row.visible.max.at,eligible.reduce((a,b)=>a.elevation>b.elevation?a:b).at);
  for(const q of row.path.filter(q=>q.at>=row.visible.start.at&&q.at<=row.visible.end.at)){
   assert(q.lit&&q.elevation>=I.VISIBLE_MIN_EL&&A.sun(q.at,observer).apparentAltitude<=I.DARK_SUN_ALT,'every published visible sample meets the conditions');
  }
 }
});

test('cancelled or invalid home requests do not start satellite work',async()=>{
 const api=setup();
 await assert.rejects(api.loadSkyEventIss({...input,isCurrent:()=>false}),{name:'AbortError'});
 await assert.rejects(api.loadSkyEventIss({...input,point:{latitude:91,longitude:139}}));
 assert.equal(api.calls.length,0);
});
