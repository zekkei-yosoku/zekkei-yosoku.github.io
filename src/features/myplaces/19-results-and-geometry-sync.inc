// Results belong to the signed-in account and the engine that made them.
// Anything else, and past days, is removed instead of being reused.
async function opportunityDbPrune(owner,engine){
 const today=opportunityDateAt(Date.now());
 await opportunityDbDo('readwrite',store=>{const request=store.openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;const v=cursor.value;if(v.owner!==owner||v.engine!==engine||v.day<today)cursor.delete();cursor.continue();};return null;}).catch(()=>{});
}
function opportunityDeviceForget(){opportunityDbDo('readwrite',store=>store.clear()).catch(()=>{});opportunityGeometryDo('readwrite',store=>store.clear()).catch(()=>{});
 // 2026-11-13 見える場所の地図（探す・新しい撮影地点）も、登録した対象の位置から作るのでアカウントと一緒に消す。
 try{indexedDB.deleteDatabase('astronotes-ridge-caps');indexedDB.deleteDatabase('astronotes-visibility-map');}catch{/* Unavailable storage has nothing to forget. */}}
// 2026-11-09 Date-independent geometry (one building outline or summit ridge per
// point, target and eye height) is kept per pair, sent with the records as
// rec:geom:<id> and received from them, so a later day or another device does not
// rebuild it from terrain and 3D models (ユーザー「記録に保存する時に稜線とか建物の縁とか
// 保持しておけば取りに行く必要はなくなる」「絶対に同期して」). Production ignores this kind.
const OPPORTUNITY_GEOMETRY_VERSION=1,opportunityGeometryRow=/^rec:geom:[a-f0-9]{40}$/,OPPORTUNITY_GEOMETRY_BODY=19000;
let opportunityGeometryDb=null,opportunityGeometryTimer=null,opportunityGeometryFlight=null;
function opportunityGeometryOpen(){
 if(opportunityGeometryDb)return opportunityGeometryDb;
 opportunityGeometryDb=new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(Error('indexedDB unavailable'));return;}
  const request=indexedDB.open('astronotes-overlap-geometry',1);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('groups'))db.createObjectStore('groups',{keyPath:'id'});};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
 opportunityGeometryDb.catch(()=>{opportunityGeometryDb=null;});
 return opportunityGeometryDb;
}
function opportunityGeometryDo(mode,work){
 return opportunityGeometryOpen().then(db=>new Promise((resolve,reject)=>{const tx=db.transaction('groups',mode),store=tx.objectStore('groups');let value;const request=work(store);if(request)request.onsuccess=()=>{value=request.result;};tx.oncomplete=()=>resolve(value);
 tx.onerror=tx.onabort=()=>reject(tx.error);}));
}
// Body and labels do not change the geometry: the sun and moon pairs share one group.
async function opportunityGeometryId(pair){return 'rec:geom:'+(await opportunityDigest(['astronotes.overlap-geometry.v'+OPPORTUNITY_GEOMETRY_VERSION,{...opportunitySemantic(pair),body:undefined}])).slice(0,40);}
async function opportunityGeometryFor(pair){
 const id=await opportunityGeometryId(pair),owner=auth?.loginId,group=await opportunityGeometryDo('readonly',store=>store.get(id)).catch(()=>null);
 return {id,entries:group?.owner===owner&&group.entries&&typeof group.entries==='object'?group.entries:{}};
}
async function opportunityGeometryKeep(id,entries){
 const owner=auth?.loginId;if(!owner||!Object.keys(entries).length)return;
 await opportunityGeometryDo('readwrite',store=>{const request=store.get(id);request.onsuccess=()=>{const old=request.result?.owner===owner?request.result.entries:{};store.put({id,owner,entries:{...old,...entries},uploaded:false,updatedAt:Date.now()});};return null;}).catch(()=>{});
 clearTimeout(opportunityGeometryTimer);opportunityGeometryTimer=setTimeout(()=>void opportunityGeometryUpload(),3000);
}
// One synced row holds at most what fits the server's 20,000-character body. A larger
// group (a line or area: many positions) continues in rows that name it as their group.
function opportunityGeometryChunks(entries){
 const chunks=[];let chunk={},size=120;
 for(const key of Object.keys(entries).sort()){
  const add=JSON.stringify(key).length+JSON.stringify(entries[key]).length+2;if(120+add>OPPORTUNITY_GEOMETRY_BODY)continue;
  if(size+add>OPPORTUNITY_GEOMETRY_BODY){chunks.push(chunk);chunk={};size=120;}
  chunk[key]=entries[key];size+=add;
 }
 if(Object.keys(chunk).length||!chunks.length)chunks.push(chunk);
 return chunks;
}
async function opportunityGeometryPart(id,k){return k?'rec:geom:'+(await opportunityDigest(['astronotes.overlap-geometry-part.v1',id,k])).slice(0,40):id;}
async function opportunityGeometryUpload(){
 if(opportunityGeometryFlight)return opportunityGeometryFlight;
 const owner=auth?.loginId,token=auth?.token;if(!owner||!token)return;
 opportunityGeometryFlight=(async()=>{
  try{
   const pending=((await opportunityGeometryDo('readonly',store=>store.getAll()).catch(()=>[]))||[]).filter(g=>g.owner===owner&&!g.uploaded);
   for(let i=0;i<pending.length;){
    if(auth?.loginId!==owner||auth?.token!==token)return;
    const batch=[],rows=[];
    for(;i<pending.length&&(rows.length<80||!batch.length);i++){
     const g=pending[i],chunks=opportunityGeometryChunks(g.entries),ids=[];
     for(let k=0;k<chunks.length;k++){const id=await opportunityGeometryPart(g.id,k);ids.push(id);rows.push({id,body:{kind:'geom',value:{v:OPPORTUNITY_GEOMETRY_VERSION,entries:chunks[k],...(k?{group:g.id}:{})}},updated_at:Date.now(),deleted:false});}
     batch.push({g,ids});
    }
    const ok=new Set();
    for(let j=0;j<rows.length;j+=100){const res=await apiTransport('POST','/sync',{records:rows.slice(j,j+100)});for(const id of res?.accepted?.records||[])ok.add(id);}
    // A group that gained entries while sending stays pending for the next round.
    await opportunityGeometryDo('readwrite',store=>{for(const {g,ids} of batch){if(!ids.every(id=>ok.has(id)))continue;const request=store.get(g.id);request.onsuccess=()=>{const now=request.result;
    if(now&&now.updatedAt===g.updatedAt)store.put({...now,uploaded:true,parts:[...new Set([...(now.parts||[]),...ids.slice(1)])]});};}return null;});
   }
  }catch{/* Kept on this device and sent after the next check. */}
  finally{opportunityGeometryFlight=null;}
 })();
 return opportunityGeometryFlight;
}
function opportunityGeometryReceive(rows){
 const owner=auth?.loginId;if(!owner||!Array.isArray(rows))return;
 const list=rows.filter(row=>row&&typeof row.id==='string'&&opportunityGeometryRow.test(row.id));if(!list.length)return;
 // Rows of one group are merged before writing; two reads of one record in a transaction see the same old value.
 const groups=new Map(),parts=new Map(),gone=[];
 for(const row of list){
  if(row.deleted){gone.push(row.id);continue;}
  let body;try{body=JSON.parse(row.body);}catch{continue;}
  const value=body?.kind==='geom'?body.value:null;
  if(value?.v!==OPPORTUNITY_GEOMETRY_VERSION||!value.entries||typeof value.entries!=='object'||Array.isArray(value.entries))continue;
  const id=typeof value.group==='string'&&opportunityGeometryRow.test(value.group)?value.group:row.id;
  groups.set(id,{...(groups.get(id)||{}),...value.entries});if(id!==row.id)(parts.get(id)||parts.set(id,new Set()).get(id)).add(row.id);
 }
 void opportunityGeometryDo('readwrite',store=>{
  for(const id of gone)if(!groups.has(id))store.delete(id);
  for(const [id,entries] of groups){
   const request=store.get(id);
   request.onsuccess=()=>{const now=request.result?.owner===owner?request.result:null;store.put({id,owner,entries:{...entries,...(now?.entries||{})},uploaded:now?now.uploaded:true,updatedAt:now?now.updatedAt:Date.now(),parts:[...new Set([...(now?.parts||[]),...(parts.get(id)||[])])]});};
  }
  return null;
 }).catch(()=>{});
}
// Rows of this kind arrive through the account sync; production code skips them.
function opportunityGeometryHook(){
 if(typeof RecordSync==='undefined'||RecordSync.opportunityGeometry)return;
 const apply=RecordSync.apply;RecordSync.apply=rows=>{opportunityGeometryReceive(rows);return apply(rows);};RecordSync.opportunityGeometry=true;
}
opportunityGeometryHook();
// 2026-11-10 Geometry of a pair that no longer exists (a removed record or place, a changed eye height or
// shape, the representative-point rows of C17) is removed from this device and from the account as
// deleted rec:geom rows (ユーザー「全部対処してよ」). Only once this login has completed a records sync and
// nothing waits to be sent, so a device that has not yet received the account's records never removes what
// another device uses; never with no pair at all, never geometry made or received in the last 10 minutes,
// and not while a pair is unavailable for want of permission. After each change of the records, otherwise
// at most hourly.
let opportunityGeometryPruned={at:0,signature:null},opportunityGeometryPruning=false;
async function opportunityGeometryPrune(){
 const owner=auth?.loginId,token=auth?.token;if(!owner||!token||opportunityGeometryPruning||opportunityGeometryPruned.signature===opportunitySignature()&&Date.now()-opportunityGeometryPruned.at<3600000)return;
 opportunityGeometryPruning=true;
 try{
  // The last account sync's own record (no sync is started here: it would redraw the screen).
  const queue=store.get('sorami.queue',[]),synced=store.get('sorami.sync',null);
  if(!Array.isArray(queue)||queue.length||synced?.loginId!==owner||synced.records!==1)return;
  const signature=opportunitySignature(),{pairs,unavailable}=opportunityPairSet(signature,['sun','moon']);
  if(!pairs.length||unavailable.some(u=>u.reason==='access'))return;
  const keep=new Set(await Promise.all(pairs.map(opportunityGeometryId)));opportunityGeometryPruned={at:Date.now(),signature};
  // Geometry made or received in the last 10 minutes stays: the records that use it may still be arriving.
  const grace=Number.isFinite(globalThis.AstroNotesGeometryGraceMs)?globalThis.AstroNotesGeometryGraceMs:600000;
  const stale=((await opportunityGeometryDo('readonly',db=>db.getAll()).catch(()=>null))||[]).filter(g=>g.owner===owner&&!keep.has(g.id)&&Date.now()-(g.updatedAt||0)>grace);
  if(!stale.length||auth?.loginId!==owner)return;
  const ids=g=>[...new Set([g.id,...(g.parts||[])])],rows=stale.flatMap(g=>ids(g).map(id=>({id,body:{},updated_at:Date.now(),deleted:true}))),ok=new Set();
  for(let i=0;i<rows.length;i+=100){const res=await apiTransport('POST','/sync',{records:rows.slice(i,i+100)});for(const id of res?.accepted?.records||[])ok.add(id);if(auth?.loginId!==owner)return;}
  await opportunityGeometryDo('readwrite',db=>{for(const g of stale)if(ids(g).every(id=>ok.has(id)))db.delete(g.id);return null;});
  opportunityDeviceStats.geometryPruned=(opportunityDeviceStats.geometryPruned||0)+stale.length;
 }catch{/* Tried again on a later pass. */}
 finally{opportunityGeometryPruning=false;}
}
const opportunityGeometryTurns=new Map();
async function opportunityGeometryTurn(id){
 const before=opportunityGeometryTurns.get(id);let release;const mine=new Promise(resolve=>{release=resolve;}),chain=(before||Promise.resolve()).then(()=>mine);
 opportunityGeometryTurns.set(id,chain);if(before)await before;
 return ()=>{release();if(opportunityGeometryTurns.get(id)===chain)opportunityGeometryTurns.delete(id);};
}
async function opportunityDigest(value){const bytes=new TextEncoder().encode(JSON.stringify(value)),digest=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}
function opportunitySemantic(pair){
 // The same fields the server's inputHash ignores: labels, record metadata.
 const value=structuredClone({...pair,id:undefined,record:undefined,sourcePlaceId:undefined});
 for(const obj of [value.place,value.target])for(const k of ['name','subtitle','note','phenomena','updatedAt','createdAt'])delete obj?.[k];
 return value;
}
function opportunityDeviceInput(pair,day){
 return {input:{...pair,contextFavorites:favorites.filter(f=>f.id===pair.target.favId).map(f=>({id:f.id,targetCategory:f.targetCategory}))},day:opportunityDateAt(day),pairId:pair.id,preferences:opportunityListSettings(),tools:(auth?.tools||[]).slice(),generation:accessState.generation,
 evaluationNow:Date.now()};
}
function opportunityDeviceRun(priority,work,flight,live=()=>true){
 return new Promise((resolve,reject)=>{
  let watcher;
  const item={work,resolve,reject,start:()=>{clearTimeout(watcher);if(flight?.queued===item)flight.queued=null;}};
  if(flight)flight.queued=item;
  const watch=()=>{
   if(!live()){
    for(const queue of [opportunityDeviceQueue.high,opportunityDeviceQueue.low]){const i=queue.indexOf(item);if(i>=0)queue.splice(i,1);}
    item.start();resolve({rows:[],cancelled:true});return;
   }
   watcher=setTimeout(watch,40);
  };
  opportunityDeviceQueue[priority].push(item);watch();opportunityDevicePump();
 });
}
function opportunityDevicePromote(flight){
 flight.priority='high';const item=flight.queued;if(!item)return;
 const i=opportunityDeviceQueue.low.indexOf(item);
 if(i>=0){opportunityDeviceQueue.low.splice(i,1);opportunityDeviceQueue.high.push(item);opportunityDevicePump();}
}
