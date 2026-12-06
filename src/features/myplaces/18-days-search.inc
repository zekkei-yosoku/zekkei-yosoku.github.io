// 2026-11-11 見え方の「重なる日時」（ユーザー「計算が遅いこと」）: 400日を40日ずつに分け、計算本体のWorkerで並行して解く。
// 早い日から順に確定し、求める件数（4件）が前の区間だけで揃えば後ろは解かない。全体に重なる（建物・塔）だけ。山、ほかの
// 重ね方、この端末が読み込んだ気象が効く地点（3km以内）は、今までどおりこの画面で計算する（nullを返す）。
async function aimDaysEngine(obs,target,body,partId,{from,limb,matchMode,days=400,limit=4,isCurrent=()=>true,onScanned=()=>{}}={}){
 if(matchMode!=='overlap'||!target||target.rim||typeof aimIsMountain==='function'&&aimIsMountain(target)||globalThis.AstroNotesDaysEngineMode==='page'||!toolAllowed('records'))return null;
 const air=AstroNotesAtmosphere.dataKey();let state;try{state=JSON.parse(air);}catch{return null;}
 const [enabled,mode,manual]=Array.isArray(state)?state:[];
 if(enabled!==true||!['auto','standard','manual','none'].includes(mode)||mode==='manual'&&!manual)return null;
 if(recordWeatherNear({latitude:obs.latitude,longitude:obs.longitude},mode==='auto'?AstroNotesAtmosphere.sources?.()||[]:[]))return null;
 try{await opportunityEngineOpen();}catch{return null;}
 if(!isCurrent())return [];
 const owner=auth?.token,generation=accessState.generation,live=()=>isCurrent()&&owner===auth?.token&&generation===accessState.generation&&air===AstroNotesAtmosphere.dataKey();
 const CHUNK=40,chunks=[];for(let d=0;d<days;d+=CHUNK)chunks.push({start:from+d*86400000,count:Math.min(CHUNK,days-d)});
 const base={obs,target,body,partId,limb,from,limit,preferences:{mode,...(mode==='manual'?{pressureHPa:manual.pressureHPa,temperatureC:manual.temperatureC}:{}),targetHeights:store.get('sorami.aimHeights',{})},tools:auth.tools.slice(),generation,evaluationNow:Date.now()};
 const results=new Array(chunks.length);let next=0,broken=false;
 // Rows of the finished chunks in front, and whether they already hold the wanted count.
 const front=()=>{const rows=[];for(let i=0;i<chunks.length&&results[i];i++){rows.push(...results[i]);if(rows.length>=limit)return {rows:rows.slice(0,limit),done:true,end:i};}let i=0;while(i<chunks.length&&results[i])i++;return {rows,done:i===chunks.length,end:i-1};};
 const lane=async slot=>{while(!broken&&live()){if(front().done)return;const i=next++;if(i>=chunks.length)return;
  const needed=()=>live()&&!broken&&!front().done;
  try{results[i]=(await opportunityEngineSolve({...base,...chunks[i]},'days',slot,needed)).rows||[];}catch(error){if(error?.message!=='calculation-cancelled')broken=true;return;}
  const f=front();onScanned(f.done&&f.rows.length>=limit?S.Cal.startOfDay(f.rows[limit-1].at)+86400000:f.end>=0?chunks[f.end].start+chunks[f.end].count*86400000:from);}};
 await Promise.all(Array.from({length:opportunityEngineSlots()},(_,k)=>lane(k)));
 if(!live())return [];if(broken)return null;
 return front().rows;
}
globalThis.AstroNotesDaysEngine=aimDaysEngine;
// 2026-11-10 探す（記録の撮影地点）も重なる日と同じ計算本体で、地点ごとに並列に確かめる（ユーザー「同じ作りにして」）。
// 大気差はこの端末の設定のまま本体へ渡し、計算は今までと同じ recordSearch（discovery）。この端末が読み込んだ気象が
// 効く地点（気象の地点から3km以内。効く範囲は2km）だけは、本体に気象が無いので今までどおりこの画面で計算する。
// 本体を使えないときは null を返し、呼び出し側が今までの計算をする。
function recordWeatherNear(place,sources){
 if(!sources.length)return false;
 const s=place.shape?AstroNotesShooting.cleanShape(place.shape):null,v=s?s.vertices:[place];
 return sources.some(o=>{
  const k=111.2*Math.cos(o.latitude*Math.PI/180),xy=p=>[(p.longitude-o.longitude)*k,(p.latitude-o.latitude)*111.2];
  if(!s)return Math.hypot(...xy(place))<=3;
  let inside=false,d=Infinity;const pts=v.map(xy),n=pts.length,closed=s.type==='area';
  for(let i=closed?0:1,j=closed?n-1:0;i<n;j=i++){
   const a=pts[j],b=pts[i];if(closed&&(a[1]>0)!==(b[1]>0)&&0<(b[0]-a[0])*(0-a[1])/(b[1]-a[1])+a[0])inside=!inside;
   const dx=b[0]-a[0],dy=b[1]-a[1],len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,-(a[0]*dx+a[1]*dy)/len)):0;d=Math.min(d,Math.hypot(a[0]+t*dx,a[1]+t*dy));
  }
  if(n===1)d=Math.hypot(...pts[0]);
  return inside||d<=3;
 });
}
async function recordEngineDiscover(plan,points,isCurrent,onProgress){
 if(!points.length||globalThis.AstroNotesDiscoveryEngine==='page'||!opportunityAllowed())return null;
 const p=AstroNotesShooting.conditions(plan);if(!p)return null;
 try{await opportunityEngineOpen();}catch{return null;}
 if(!isCurrent())return {rows:[],failed:0,cancelled:true};
 const air=AstroNotesAtmosphere.dataKey();
 // The refraction the page's calculation actually uses (its atmosphere state), not the saved setting.
 let state;try{state=JSON.parse(air);}catch{return null;}
 const [enabled,mode,manual]=Array.isArray(state)?state:[];
 if(enabled!==true||!['auto','standard','manual','none'].includes(mode)||mode==='manual'&&!manual)return null;
 const sources=mode==='auto'?AstroNotesAtmosphere.sources?.()||[]:[];
 const owner=auth?.token,generation=accessState.generation,revision=version;
 const live=()=>isCurrent()&&owner===auth?.token&&generation===accessState.generation&&revision===version&&air===AstroNotesAtmosphere.dataKey()&&toolAllowed('records');
 const local=[],remote=[];for(const [i,e] of points.entries())(recordWeatherNear(e.place,sources)?local:remote).push(i);
 // The engine reads favorites only for saved targets and for a place by its id; send just those.
 const savedTargets=favorites.filter(f=>Number.isFinite(f.targetHeightM)||f.id===plan.target?.favId);
 const favoritesFor=e=>{const own=favorites.filter(f=>(f.id===e.place.id||f.id===e.place.sourcePlaceId)&&!savedTargets.includes(f));return own.length?[...savedTargets,...own]:savedTargets;};
 const base={plan,preferences:{mode,...(mode==='manual'?{pressureHPa:manual.pressureHPa,temperatureC:manual.temperatureC}:{}),targetHeights:store.get('sorami.aimHeights',{})},tools:auth.tools.slice(),generation,evaluationNow:Date.now()};
 const results=new Array(points.length);let processed=0,broken=null;
 const done=i=>{processed++;onProgress?.({checked:processed,total:points.length});};
 // Each place always goes to the same worker, which keeps its ground heights and outlines from the
 // previous days (a place sent to another worker would read every terrain tile again).
 const queues=Array.from({length:opportunityEngineSlots()},()=>[]);
 for(const i of remote)queues[parseInt(recordHash(points[i].place.discoveryKey||points[i].place.id||String(i)).slice(0,8),16)%queues.length].push(i);
 // Places go in groups of 8: on an iPhone each round trip to a worker costs about 0.1 s.
 const lane=async(queue,slot)=>{
  for(let k=0;k<queue.length;k+=8){
   if(broken||!live())return;
   const group=queue.slice(k,k+8),own=[...new Set(group.flatMap(i=>favoritesFor(points[i])))];
   try{const r=await opportunityEngineSolve({...base,favorites:own,entries:group.map(i=>points[i])},'discover',slot,()=>!broken&&live());
    if(!Array.isArray(r?.results)||r.results.length!==group.length)throw Error('discovery result');group.forEach((i,n)=>{results[i]=r.results[n];});}catch(e){broken=e;return;}
   for(const i of group)done(i);
  }
 };
 recordDiscoveryBusy++;try{await Promise.all(queues.map(lane));}finally{recordDiscoveryBusy--;opportunityDevicePump();}
 if(!live())return {rows:[],failed:0,cancelled:true};
 // The engine could not finish: the rest is computed here as before.
 const rest=[...local,...remote.filter(i=>!results[i])];
 if(rest.length){
  const value=await recordSearch(plan,rest.map(i=>points[i]),{isCurrent:live,onProgress:step=>onProgress?.({checked:processed+step.checked,total:points.length})});
  if(value.cancelled||!live())return {rows:[],failed:0,cancelled:true};
  processed+=rest.length;results.push(value);
 }
 const rows=[],issues=[];let failed=0,checked=0,stepM;
 for(const [i,r] of results.entries()){
  if(!r)continue;
  for(const row of r.rows||[])rows.push(i<points.length?{...row,record:points[i].record}:row);
  failed+=r.failed||0;checked+=r.checked||0;stepM=r.stepM??stepM;issues.push(...(r.issues||[]));
 }
 rows.sort((a,b)=>a.event.at-b.event.at||a.place.name.localeCompare(b.place.name));
 return {rows,failed,...(checked?{checked}:{}),...(stepM?{stepM}:{}),...(issues.length?{issues}:{})};
}
function opportunityDbOpen(){
 if(opportunityDb)return opportunityDb;
 opportunityDb=new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(Error('indexedDB unavailable'));return;}
  const request=indexedDB.open('astronotes-overlap-device',1);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('results'))db.createObjectStore('results',{keyPath:'key'}).createIndex('day','day');};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
 opportunityDb.catch(()=>{opportunityDb=null;});
 return opportunityDb;
}
function opportunityDbDo(mode,work){
 return opportunityDbOpen().then(db=>new Promise((resolve,reject)=>{const tx=db.transaction('results',mode),store=tx.objectStore('results');let value;const request=work(store);if(request)request.onsuccess=()=>{value=request.result;};tx.oncomplete=()=>resolve(value);
 tx.onerror=tx.onabort=()=>reject(tx.error);}));
}
