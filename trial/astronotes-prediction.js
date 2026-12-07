/* Private forecast evaluations; local astronomical drawing stays synchronous. */
(function(global){
 'use strict';
 const IDS=['sunset','sunrise','starrySky','seaOfClouds','cityCloudSea','rainbow','rime','diamondDust'];
 const BASE='https://zekkei-api.okayu-sorami.workers.dev/prediction';
 const VERSION='e189-core-8e6930c-v4';
 const TTL=30*60*1000,CACHE='sorami-predictions-quality-20261107-v1';
 // 予報の形を変えて名前を替えるたびに、古い名前の保存が端末に残り続けていた（2026-10-21 総点検で6個）。今の名前以外は消す
 try{if(typeof caches!=='undefined'&&caches&&typeof caches.keys==='function')caches.keys().then(ks=>{for(const k of ks)if(k.startsWith('sorami-predictions')&&k!==CACHE+'-main'&&k!==CACHE+'-visibility')caches.delete(k);}).catch(()=>{});}catch{/* 古い控えの掃除は失敗してもよい */}
 const conditions=p=>({latitude:p.latitude,longitude:p.longitude,elevation:p.elevation??null,eyeHeightAGL:p.eyeHeightAGL??1.5,terrain:p.terrain??null});
 const key=p=>JSON.stringify(conditions(p));
 const day=(ms,offset)=>Math.floor((ms+offset*1000)/86400000)*86400000-offset*1000;
 // Preserve the server's actual scoring revision in saved pre-event rounds.
 // Old servers remain readable during rollback; their legacy version is known.
 function annotateVersion(dto){
  if(dto.scoringVersion!==undefined&&(typeof dto.scoringVersion!=='string'||!dto.scoringVersion.length||dto.scoringVersion.length>100))throw Error('予測の版を確認できません');
  for(const rows of Object.values(dto.weeks))for(const row of rows){
   row.evaluation.algorithmVersion=dto.algorithmVersion;
   row.evaluation.scoringVersion=dto.scoringVersion??dto.algorithmVersion;
   row.evaluation.predictionAsOf=dto.asOf;
   row.evaluation.fetchedAt=dto.bundle.fetchedAt;
  }
  return dto;
 }
 function validate(dto,place){
  if(!dto||dto.schemaVersion!==1||dto.algorithmVersion!==VERSION||!dto.place||key(dto.place)!==key(place)||!Number.isFinite(dto.asOf)||!Number.isFinite(dto.bundle?.fetchedAt)||!Number.isFinite(dto.bundle?.utcOffsetSeconds)||Math.abs(dto.bundle.utcOffsetSeconds)>86400||!dto.bundle.home?.byModel||
  !dto.weeks)throw Error('予測データを確認できません');
  for(const id of IDS){const rows=dto.weeks[id];if(!Array.isArray(rows)||rows.length>14)throw Error('予測データを確認できません');for(const row of rows){const e=row?.evaluation;
  if(!Number.isFinite(row?.dayMs)||!e||!Number.isFinite(e.score)||e.score<0||e.score>100||(e.unavailable?typeof e.unavailable.kind!=='string':(!e.rank||!['spectacular','good','fair','poor'].includes(e.rank.key)))||!Array.isArray(e.factors)||e.factors.length>50)throw Error('予測データを確認できません');
   if(e.afterglow){const a=e.afterglow,s=a.scores;
   if(a.descriptive!==undefined&&typeof a.descriptive!=='boolean'||a.ceiling!==undefined&&(!Number.isFinite(a.ceiling)||a.ceiling<0||a.ceiling>100||e.score>a.ceiling)||!['sunrise','sunset'].includes(id)||!['gradient','clouds'].includes(a.style)||(s&&(![s.gradient,
   s.clouds].every(v=>Number.isFinite(v)&&v>=0&&v<=100)||Math.abs(e.score-Math.max(s.gradient,s.clouds))>1e-8||s[a.style]!==e.score)))throw Error('空の見え方を確認できません');}
   if(e.twilight!==undefined){const t=e.twilight;
   if(!t||typeof t.method!=='string'||!['sunrise',
   'sunset'].includes(id)||!Array.isArray(t.phases)||t.phases.length<1||t.phases.length>4||(t.best!==null&&!t.phases.some(p=>p.id===t.best))||!t.phases.every(p=>p&&typeof p.id==='string'&&typeof p.label==='string'&&p.label.length<=12&&(p.score===null||(Number.isFinite(p.score)&&p.score>=0&&
   p.score<=100))&&(p.verified===undefined||p.verified===false)&&(p.window===null||(Array.isArray(p.window)&&p.window.length===2&&p.window.every(Number.isFinite)&&p.window[0]<=p.window[1]))))throw Error('時間帯の見込みを確認できません');
   }
   // 月の時間帯ごとの見込み（2026-10-21）。形が合わなければ捨てる（本体の予報は出し続ける）
   if(e.timeBands!==undefined){const t=e.timeBands,
   ok=id==='moon'&&t&&typeof t.method==='string'&&Array.isArray(t.phases)&&t.phases.length>=1&&t.phases.length<=3&&t.phases.every(p=>p&&typeof p.id==='string'&&typeof p.label==='string'&&p.label.length<=12&&(p.score===null||(Number.isFinite(p.score)&&p.score>=0&&p.score<=100))&&
   Array.isArray(p.window)&&p.window.length===2&&p.window.every(Number.isFinite)&&p.window[0]<=p.window[1]);
   if(!ok)delete e.timeBands;}
  }}
  return annotateVersion(dto);
 }
 function fresh(dto,place,now){try{validate(dto,place);return now>=dto.asOf&&now-dto.asOf<TTL&&now>=dto.bundle.fetchedAt&&now-dto.bundle.fetchedAt<TTL&&day(now,dto.bundle.utcOffsetSeconds)===day(dto.asOf,dto.bundle.utcOffsetSeconds);}catch{return false;}}
 function restore(value,S){
  if(!value||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map(x=>restore(x,S));
  if(Array.isArray(value.times)&&value.columns&&typeof value.columns==='object')return new S.Series(value.times,value.columns);
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,restore(v,S)]));
 }
 async function readResponse(response,onProgress){
  if(!response.headers.get('content-type')?.includes('application/x-ndjson'))return response.json();
  const reader=response.body?.getReader();if(!reader)throw Error('予測を取得できませんでした');
  const decoder=new TextDecoder();let buffer='',bytes=0,result=null,finished=false;
  const line=text=>{
   if(!text.trim())return;const row=JSON.parse(text);
   if(row.type==='progress'){
    if(finished||!['prepare','fetch','calculate','finish','cached'].includes(row.phase)||!Number.isInteger(row.completed)||!Number.isInteger(row.total)||row.total<0||row.total>64||row.completed<0||row.completed>row.total)throw Error('進捗データを確認できません');
    onProgress?.({phase:row.phase,completed:row.completed,total:row.total});
   }else if(row.type==='result'&&!finished){result=row.data;finished=true;}
   else if(row.type==='error')throw Error('予測を取得できませんでした');
   else throw Error('予測データを確認できません');
  };
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>9*1024*1024)throw Error('予測データが大きすぎます');buffer+=decoder.decode(value,{stream:true});let end;while((end=buffer.indexOf('\n'))>=0){line(buffer.slice(0,end));buffer=buffer.slice(end+1);
  }}buffer+=decoder.decode();if(buffer.trim())line(buffer);if(!finished)throw Error('予測の受信が途中で止まりました');return result;}
  finally{try{await reader.cancel();}catch{/* 既に閉じた受信は止めるものがない */}}
 }
 function createClient({endpoint=BASE,transport=global.fetch,cacheStorage=global.caches,now=Date.now,makeInput=conditions,verify=validate,identityOf=key,cacheName=CACHE+'-main',maxEntries=4}={}){
  const pending=new Map(),completed=new Map(),watchers=new Map();
  const publish=(identity,p)=>{const group=watchers.get(identity);if(!group)return;group.latest=p;for(const callback of group.listeners)try{callback(p);}catch(e){globalThis.AstroNotesErrors?.note('prediction.progress',e);}};
  async function obtain(input,identity){
   const hit=completed.get(identity);
   const isFresh=async dto=>{try{await verify(dto,input);return now()>=dto.asOf&&now()-dto.asOf<TTL&&now()>=dto.bundle.fetchedAt&&now()-dto.bundle.fetchedAt<TTL&&day(now(),dto.bundle.utcOffsetSeconds)===day(dto.asOf,dto.bundle.utcOffsetSeconds)&&(!dto.retryAt||now()<dto.retryAt);}catch{return false;
   }};
   if(hit&&await isFresh(hit)){completed.delete(identity);completed.set(identity,hit);publish(identity,{phase:"cached",completed:0,total:0});return hit;}
   if(pending.has(identity))return pending.get(identity);
   const job=(async()=>{
    let cache;const cacheURL=endpoint+'?conditions='+encodeURIComponent(identity);
    try{cache=await cacheStorage?.open(cacheName);const saved=await cache?.match(cacheURL);if(saved){const dto=await saved.json();if(await isFresh(dto)){completed.set(identity,dto);while(completed.size>maxEntries)completed.delete(completed.keys().next().value);
    publish(identity,{phase:"cached",completed:0,total:0});return dto;}}}catch{cache=null;}
    let dto; const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
    try {
     const response=await transport(endpoint,{method:'POST',headers:{'content-type':'application/json',accept:'application/x-ndjson'},body:JSON.stringify(input),signal:controller.signal});
     if(!response.ok)throw Error('予測を取得できませんでした');
     dto=await verify(await readResponse(response,p=>publish(identity,p)),input);
    } finally { clearTimeout(timer); }
    completed.set(identity,dto);
    while(completed.size>maxEntries)completed.delete(completed.keys().next().value);
    if(cache)try{await cache.put(cacheURL,new Response(JSON.stringify(dto),{headers:{'content-type':'application/json'}}));
     const keys=await cache.keys();for(const req of keys.slice(0,Math.max(0,keys.length-maxEntries)))await cache.delete(req);
    }catch{/* Cache availability never blocks this result. */}
    return dto;
   })();pending.set(identity,job);
   try{return await job;}finally{if(pending.get(identity)===job)pending.delete(identity);}
  }
  async function request(place,{onProgress}={}){
   const input=makeInput(place),identity=await identityOf(input);let group=watchers.get(identity);if(!group){group={listeners:new Set(),latest:null};watchers.set(identity,group);}
   if(typeof onProgress==='function'){group.listeners.add(onProgress);if(group.latest)try{onProgress(group.latest);}catch(e){globalThis.AstroNotesErrors?.note('prediction.progress',e);}}
   try{return await obtain(input,identity);}finally{group.listeners.delete(onProgress);if(!group.listeners.size&&!pending.has(identity))watchers.delete(identity);}
  }
  return {request};
 }
 const slimProfile=p=>p?.map(x=>({azimuth:x.azimuth,horizonAngleDeg:x.horizonAngleDeg}))??null;
 function visibilityInput({kind,place,observer,terrain,urban,geometry,dayMs}){
  const o=observer,g=geometry;
  return {kind,place:conditions(place),observer:{latitude:o.latitude,longitude:o.longitude,groundM:o.groundM,eyeHeightAGL:o.eyeHeightAGL,locationScope:o.locationScope,elevation:o.groundM+o.eyeHeightAGL},terrain:kind.startsWith('moon')?slimProfile(terrain):null,
  urban:kind.startsWith('moon')?slimProfile(urban):null,geometry:kind==='fuji'?{available:g.available,classification:g.classification,fraction:g.fraction,distanceKm:g.distanceKm,apparentSize:g.apparentSize?{widthDeg:g.apparentSize.widthDeg,heightDeg:g.apparentSize.heightDeg,deg:g.apparentSize.deg,
  moonDiameters:g.apparentSize.moonDiameters,key:g.apparentSize.key,label:g.apparentSize.label}:null}:null,dayMs:kind==='moonDetail'?dayMs:null};
 }
 const Core=global.AstroNotes||(typeof require!=='undefined'?require('./astronotes-core.js'):null);
 const hashVisibility=async input=>'visibility:'+await Core.Digest.sha256Hex(new TextEncoder().encode(JSON.stringify(input)));
 async function validateVisibility(dto,input){
  if(!dto||dto.schemaVersion!==1||dto.algorithmVersion!==VERSION||key(dto.place)!==key(input.place)||!Number.isFinite(dto.asOf)||!Number.isFinite(dto.bundle?.fetchedAt)||!Number.isFinite(dto.bundle?.utcOffsetSeconds)||!dto.weeks||!Array.isArray(dto.days)||dto.days.length>14||
  typeof dto.visibilityKey!=='string')throw Error('可視予測を確認できません');
  const ids=input.kind==='moon'?['moon']:input.kind==='moonDetail'?[]:['fuji',...(dto.weeks.capCloud?['capCloud']:[])];
  for(const id of ids){const rows=dto.weeks[id];if(!Array.isArray(rows)||rows.length>14)throw Error('可視予測を確認できません');for(const row of rows){const e=row?.evaluation;
  if(!Number.isFinite(row?.dayMs)||!e||!Number.isFinite(e.score)||e.score<0||e.score>100||!Array.isArray(e.factors))throw Error('可視予測を確認できません');}}
  if(dto.visibilityKey!==await hashVisibility(input))throw Error('観測条件が一致しません');
  if(input.kind==='moonDetail'&&(!Array.isArray(dto.moonVisibility)||dto.moonVisibility.length!==1||dto.moonVisibility[0].dayMs!==input.dayMs))throw Error('月の可視予測を確認できません');
  return annotateVersion(dto);
 }
 const client=createClient();
 const visibilityClient=createClient({endpoint:BASE+'/visibility',makeInput:visibilityInput,identityOf:hashVisibility,verify:validateVisibility,cacheName:CACHE+'-visibility',maxEntries:64});
 const API={IDS,VERSION,createClient,validate,fresh,restore,visibilityInput,hashVisibility,validateVisibility,async visibility(input){const normalized=visibilityInput(input),dto=await visibilityClient.request(input);if(dto.visibilityKey!==await hashVisibility(normalized))throw Error('観測条件が一致しません');return dto;},async fetch(place,S=global.AstroNotes,{onProgress}={}){const dto=await client.request(place,{onProgress});return {...dto,bundle:restore(dto.bundle,S)};}};
 global.AstroNotesPrediction=API;
 if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof globalThis!=='undefined'?globalThis:window);

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotes!=='undefined')globalThis.Sorami=AstroNotes;if(typeof AstroNotesPrediction!=='undefined')globalThis.SoramiPrediction=AstroNotesPrediction;
