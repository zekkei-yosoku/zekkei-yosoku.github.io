const createServerOpportunityScan=function createServerOpportunityScan({api,start,end,bodies,placeIds,targetIds=null,sourceRev,isCurrent,onStart=()=>{},onProgress=()=>{},onDay=()=>{},pollDelay=ms=>new Promise(r=>setTimeout(r,ms)),initialView=null}){
 const dayMs=86400000,date=at=>new Date(at+32400000).toISOString().slice(0,10),at=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))throw Error('invalid overlap day');const n=Date.parse(value+'T00:00:00+09:00');if(!Number.isFinite(n)||date(n)!==value)throw Error('invalid overlap day');return n;};
 const model='geometric-candidate-v1',state={model,day:start,end,through:start,rows:[],pending:[],failures:[],checked:0,total:0,done:false,running:false,cancelled:false,error:null,status:'preparing',viewId:null,nextCursor:null};
 let controller=new AbortController(),cursor=date(start),action='ensure',initial=initialView,generation=null,completedChecked=0;
 const seen=new Set(),settled=new Set();let buffered=[];
 const current=()=>!state.cancelled&&!controller.signal.aborted&&isCurrent();
 const request=(method,path,body)=>api(method,path,body,controller.signal);
 function cancel(){state.cancelled=true;controller.abort();}
 async function assemble(response){
  if(!response?.transport)return response;
  const anchor=response,first=anchor.transport,invalid=()=>Error('計算結果の受信を確認できません。再試行してください。');
  if(typeof anchor.viewId!=='string'||typeof anchor.generation!=='string'||!['ready','partial'].includes(anchor.status)||!first||typeof first.id!=='string'||!/^([a-f0-9]{64})$/.test(first.id)||!Number.isInteger(first.count)||first.count<2||first.count>2048||first.index!==0)throw invalid();
  if(generation!==null&&generation!==anchor.generation)throw Object.assign(invalid(),{code:'overlap_stale'});
  const chunks=[],encoder=new TextEncoder();let bytes=0;
  for(let index=0;index<first.count;index++){
   if(!current())throw new DOMException('cancelled','AbortError');
   if(index)response=await request('GET','/overlaps?viewId='+encodeURIComponent(anchor.viewId)+'&cursor='+encodeURIComponent(cursor)+'&part='+index);
   if(!current())throw new DOMException('cancelled','AbortError');
   const part=response?.transport;
   if(response?.viewId!==anchor.viewId||response?.generation!==anchor.generation||response?.status!==anchor.status||!part||part.id!==first.id||part.index!==index||part.count!==first.count||part.nextPart!==(index+1<first.count?index+1:null)||typeof part.text!=='string')throw invalid();
   const size=encoder.encode(part.text).byteLength;bytes+=size;if(size>48*1024||bytes>64*1024*1024)throw invalid();chunks.push(part.text);
  }
  const raw=chunks.join(''),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(raw)))].map(n=>n.toString(16).padStart(2,'0')).join('');
  if(!current())throw new DOMException('cancelled','AbortError');if(digest!==first.id)throw invalid();
  let page;try{page=JSON.parse(raw);}catch{throw invalid();}
  if(page?.transport||page?.viewId!==anchor.viewId||page?.generation!==anchor.generation||page?.status!==anchor.status)throw invalid();return page;
 }
 function publishBuffered(){
  let through=state.through;const accepted=[];
  for(const entry of buffered){if(entry.stamp>=end)break;if(entry.stamp!==through)throw Error('overlap days are not contiguous');accepted.push(entry);through=entry.stamp+dayMs;}
  if(!accepted.length)throw Error('invalid overlap cursor');
  for(const {day,stamp,rows}of accepted){for(const row of rows){if(seen.has(row.id))continue;seen.add(row.id);state.rows.push(row);}if(day.unknownPairs)state.failures.push({day:stamp,count:day.unknownPairs});settled.add(day.day);}
  buffered=buffered.slice(accepted.length);completedChecked+=accepted.reduce((n,d)=>n+d.day.checkedPairs,0);state.checked=completedChecked;state.through=state.day=through;
  state.done=true;state.end=through;state.total=state.checked;onDay(state);
 }
 function ingest(response){
  if(!response||!['preparing','ready','partial','failed'].includes(response.status)||typeof response.viewId!=='string'||!Array.isArray(response.days)||response.days.length>7)throw Error('invalid overlap response');
  if(response.model!==model)throw Object.assign(Error('一覧の計算条件が更新されました。再試行してください。'),{code:'overlap_model_mismatch'});
  if(generation!==null&&generation!==response.generation)throw Object.assign(Error('結果の条件が変わりました。再試行してください。'),{code:'overlap_stale'});
  generation=response.generation;state.viewId=response.viewId;state.status=response.status;state.nextCursor=response.nextCursor??null;
  if(response.status==='failed')throw Object.assign(Error(response.error?.message||'計算の準備を完了できませんでした。再試行してください。'),{code:response.error?.code||'overlap_plan_failed'});
  let wireThrough=at(cursor);const validated=[];
  for(const day of response.days){
   const stamp=at(day.day);if(stamp!==wireThrough)throw Error('overlap days are not contiguous');wireThrough=stamp+dayMs;
   // The API exposes only settled days. complete=false means unknown pairs,
   // not an unfinished day; keep these visible with an explicit warning.
   if(!Array.isArray(day.rows)||!Number.isFinite(day.unknownPairs)||!Number.isFinite(day.checkedPairs))throw Error('invalid overlap coverage');
   const rows=day.rows.map(row=>{if(!Number.isFinite(row.event?.at)||row.event.at<stamp||row.event.at>=stamp+dayMs||!row.place||!row.target||!bodies.includes(row.body)||(placeIds&&!placeIds.includes(row.sourcePlaceId)))throw Error('invalid overlap row');
   return {...row,id:row.id||JSON.stringify([row.pairId,row.event.at,row.place.latitude,row.place.longitude,row.place.groundManualM,row.place.eyeHeightAGL])};
   // The API filters by place only; the chosen targets are kept here.
   }).filter(row=>!targetIds||targetIds.includes(row.target.id)).sort((a,b)=>a.event.at-b.event.at||String(a.place.name).localeCompare(String(b.place.name),'ja')||String(a.target.name).localeCompare(String(b.target.name),'ja'));
   // A server page may include later days from its shared cache. Validate the
   // whole wire page while publishing only the requested date range.
   if(stamp>=start&&!settled.has(day.day))validated.push({day,stamp,rows});
  }
  if(response.days.length){
   const boundary=at(response.coverage?.attemptedThroughExclusive);
   if(boundary!==wireThrough||response.nextCursor!==date(wireThrough)||!validated.length)throw Error('invalid overlap cursor');
   // Cache validated later days too: the API accepts only frozen page cursors,
   // so a future extension must consume this remainder before requesting more.
   buffered.push(...validated);publishBuffered();
  }else{state.checked=completedChecked+(Number(response.coverage?.checkedPairs)||0);state.total=Math.max(state.checked,completedChecked+(Number(response.coverage?.totalPairs)||0));}
  onProgress(state);
 }
 async function advance(){
  if(state.running||state.done||!current())return state;
  state.running=true;state.error=null;
  try{
   onStart(state);
   while(current()){
    if(action==='buffered'){publishBuffered();onProgress(state);return state;}
    let response;
    if(initial){response=initial;initial=null;}
    else if(action==='ensure')response=await request('POST','/overlaps/ensure',{environment:'trial',startDay:date(start),bodies,placeIds,sourceRev});
    else if(action==='extend')response=await request('POST','/overlaps/extend',{viewId:state.viewId,cursor});
    else if(action==='retry')response=await request('POST','/overlaps/retry',{viewId:state.viewId});
    else response=await request('GET','/overlaps?viewId='+encodeURIComponent(state.viewId)+'&cursor='+encodeURIComponent(cursor));
    if(!current()){cancel();return state;}
    response=await assemble(response);if(!current()){cancel();return state;}
    ingest(response);action='poll';if(state.done)return state;
    // Cancellation releases the waiter immediately even if a custom clock is used.
    await new Promise(resolve=>{const finish=()=>{controller.signal.removeEventListener('abort',finish);resolve();};controller.signal.addEventListener('abort',finish,{once:true});Promise.resolve(pollDelay(Math.max(250,Math.min(10000,response.retryAfterMs||2000)))).then(finish,finish);});
   }
  }catch(error){if(!current()){cancel();return state;}state.error=error;state.done=true;state.status='error';}
  finally{state.running=false;}
  return state;
 }
 function extend(nextEnd){if(!state.done||state.running||state.error||state.cancelled||!state.nextCursor||nextEnd<=state.through)return false;cursor=state.nextCursor;state.end=nextEnd;end=nextEnd;state.done=false;action=buffered.length?'buffered':'extend';return true;}
 function retry(){if(state.running||state.cancelled)return false;state.rows=[];state.failures=[];state.checked=0;completedChecked=0;state.through=state.day=start;state.end=end;state.error=null;state.done=false;seen.clear();settled.clear();buffered=[];cursor=date(start);
 generation=null;action=state.viewId?'retry':'ensure';return true;}
 return {state,advance,extend,retry,cancel};
};
const geometricOpportunitySettings=function geometricOpportunitySettings(value={}){
 return {model:'geometric-candidate-v1',mode:'none',refractionCoefficient:0,effectiveEarthRadiusFactor:1,targetHeights:Object.fromEntries(Object.entries(value.targetHeights??{}).sort(([a],[b])=>a.localeCompare(b)).map(([key,height])=>[key,height]))};
};
const createServerOpportunityPreferences=function createServerOpportunityPreferences({api,getSession,getSettings,applySettings,sync,canUse=()=>true}){
 const state={enabled:null,prepare:false,settings:null,prefRev:null,sourceRev:null,error:null};
 const currentModel=value=>value?.model==='geometric-candidate-v1'&&value.mode==='none'&&value.refractionCoefficient===0&&value.effectiveEarthRadiusFactor===1&&Object.keys(value).every(k=>['model','mode','refractionCoefficient','effectiveEarthRadiusFactor','targetHeights'].includes(k));
 let owner=null,controller=null,flight=null,loaded=false,dirty=null,edit=0,epoch=0;
 const key=()=>JSON.stringify(getSession());
 function reset(){controller?.abort();controller=new AbortController();owner=key();flight=null;loaded=false;dirty=null;edit++;epoch++;Object.assign(state,{enabled:null,prepare:false,settings:null,prefRev:null,sourceRev:null,error:null});}
 function changed(){if(owner!==key())reset();const next=geometricOpportunitySettings(getSettings());if(state.settings&&JSON.stringify(next)===JSON.stringify(geometricOpportunitySettings(state.settings))&&!dirty)return false;dirty=next;edit++;return true;}
 async function prepare({refresh=false}={}){
  if(owner!==key())reset();if(!canUse())return state;if(flight)return flight;
  const ticket=owner,ticketEpoch=epoch,signal=controller.signal,current=()=>epoch===ticketEpoch&&owner===ticket&&key()===ticket&&!signal.aborted&&canUse();
  const call=(method,path,body)=>api(method,path,body,signal);
  flight=(async()=>{
   try{
    if(!loaded||refresh){const data=await call('GET','/overlap-preferences');if(!current())throw new DOMException('cancelled','AbortError');
     // The old API/test fixture omits enabled; only that explicit compatibility
     // response, or enabled=false, permits the on-device solver.
     if(!data||typeof data!=='object'||(state.enabled===true&&typeof data.enabled!=='boolean'))throw Error('サーバーの設定を確認できません。再試行してください。');
     Object.assign(state,{enabled:data.enabled===true,prepare:data.prepare===true,settings:data.settings??null,prefRev:data.prefRev??0,sourceRev:data.sourceRev??null});loaded=true;
     if((state.enabled||state.prepare)&&state.settings&&!dirty)applySettings(structuredClone(state.settings));
    }
    // During rollout the server may prepare results while the existing local
    // list remains active. Sync preferences without enabling remote reads.
    if(!state.enabled&&!state.prepare)return state;
    const migration=state.settings&&!currentModel(state.settings);
    if(!state.settings||dirty||migration){const value=dirty||geometricOpportunitySettings(state.settings||getSettings()),revision=edit;const data=await call('POST','/overlap-preferences',{environment:'trial',settings:value,expectedPrefRev:state.prefRev||0});
    if(!current())throw new DOMException('cancelled','AbortError');Object.assign(state,data);if(revision===edit){dirty=null;applySettings(structuredClone(state.settings));}else return await saveLatest();}
    if(!currentModel(state.settings))throw Error('一覧の計算条件を更新できません。再試行してください。');state.error=null;return state;
   }catch(error){if(current()){state.error=error;if(error.status===409){dirty=null;loaded=false;}}throw error;}
  })().finally(()=>{if(epoch===ticketEpoch&&owner===ticket)flight=null;});return flight;
  async function saveLatest(){while(dirty){const value=dirty,revision=edit;const data=await call('POST','/overlap-preferences',{environment:'trial',settings:value,expectedPrefRev:state.prefRev});if(!current())throw new DOMException('cancelled','AbortError');Object.assign(state,data);
  if(revision===edit){dirty=null;applySettings(structuredClone(state.settings));}}if(!currentModel(state.settings))throw Error('一覧の計算条件を更新できません。再試行してください。');state.error=null;return state;}
 }
 async function ready(){await prepare();if(!state.enabled)return state;const ticket=key();await sync();if(ticket!==key()||!canUse())throw new DOMException('cancelled','AbortError');return prepare({refresh:true});}
 function cancel(){reset();}
 return {state,prepare,ready,changed,cancel};
};
const createRecordHeightCandidates=function createRecordHeightCandidates(deps){
 const {shooting,align,bodies,atmosphere,astro,terrain=null,scanHeights,rangeOf,isMountain,observerAt,elevationAt,ensure,viewFor=null,mountainRidge=null,summitCapM=300,yieldTask=()=>new Promise(r=>setTimeout(r,0)),clock=()=>Date.now(),limits={}}=deps;
 const LIM={heights:48,positions:12000,shapeMs:45000,views:64,evaluations:512,regions:512,states:40000,coarseMs:600000,leafMs:20000,mergeMs:1800000,pointMs:15000,...limits};
 const DAY=86400000,RAD=Math.PI/180,DEG=180/Math.PI,MOON_KM=300000,EARTH_KM=6371.0088;
 const lru=n=>{const m=new Map();return {get(k){if(!m.has(k))return undefined;const v=m.get(k);m.delete(k);m.set(k,v);return v;},set(k,v){m.delete(k);m.set(k,v);while(m.size>n)m.delete(m.keys().next().value);return v;},delete(k){m.delete(k);},get size(){return m.size;}};};
 const views=lru(LIM.views),evals=lru(LIM.evaluations),regions=lru(LIM.regions),states=lru(LIM.states);
 const stats={realEvaluations:0,verifications:0,certificates:0,geometryBuilds:0,leafTests:0,bodyStates:0};
 const unit=(az,alt)=>{const a=az*RAD,h=alt*RAD;return [Math.cos(h)*Math.sin(a),Math.cos(h)*Math.cos(a),Math.sin(h)];};
 const angle=(u,v)=>{const c=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];return Math.atan2(Math.hypot(c[0],c[1],c[2]),u[0]*v[0]+u[1]*v[1]+u[2]*v[2])*DEG;};
 const altOf=u=>Math.asin(Math.max(-1,Math.min(1,u[2])))*DEG,azOf=u=>(Math.atan2(u[0],u[1])*DEG+360)%360;
 const azDiff=(a,b)=>((a-b+540)%360)-180;
 const cancelled=()=>Error('height-cancelled');
 const ready=()=>typeof align?.heightVertices==='function'&&typeof align?.viewProjector==='function'&&typeof atmosphere?.refractionBounds==='function'&&typeof bodies?.state==='function'&&typeof scanHeights==='function';
 const placeAt=(ctx,h)=>({...ctx.place,eyeHeightAGL:h,standAglM:h,stand:'ground',groundManualM:ctx.ground});
 // The eye height is the stand height itself. A second 1.5m must never be added.
 function observer(ctx,h){
  const obs=observerAt(placeAt(ctx,h),ctx.ground);
  if(!obs||Math.abs(obs.eyeM-h)>1e-9||Math.abs(obs.elevation-ctx.ground)>1e-9)throw Error('height-observer');
  return obs;
 }
 const viewOf=(obs,p)=>{
  const k=JSON.stringify([obs,p.target,p.body,p.partId,p.limb,p.matchMode??null,atmosphere.dataKey?.()??null]);let v=views.get(k);
  if(!v){v=Promise.resolve().then(async()=>{const prepared=viewFor?await viewFor(obs,p):null;if(prepared)return prepared;const o=shooting.searchOptions(p,isMountain);
  return o.broad&&o.disc||o.partId==='__whole'&&!isMountain(p.target)?align.prepareDailyView(obs,p.target,p.body,{partId:o.partId,eyeM:obs.eyeM,...(o.pointOnly?{pointOnly:true}:{})}):null;}).catch(e=>{views.delete(k);throw e;});views.set(k,v);}
  return v;
 };
 const closeness=(ctx,e)=>ctx.family==='overlap'?(Number.isFinite(e.distanceToTarget)?e.distanceToTarget-(e.radius||0):Infinity):(Number.isFinite(e.gap)?Math.abs(e.gap)-Math.max(1/60,.2*(e.radius||0)):Infinity);
 const shapeOk=(ctx,e)=>!ctx.shape||e.spatialMatched!==false&&(!Number.isFinite(e.altitude)||ctx.o.disc||e.altitude>0)&&shooting.shapeContains(ctx.shape,ctx.place);
 // Same point path as Shooting.candidates: observerAt → viewFor → eventsFor → day window → matches.
 function real(ctx,h){
  const k=ctx.key+'|'+h.toFixed(1);ctx.heights.add(h);let r=evals.get(k);if(r)return r;
  r=(async()=>{
   const obs=observer(ctx,h),view=await viewOf(obs,ctx.p);stats.realEvaluations++;
   const events=shooting.eventsFor(ctx.p,obs,ctx.start,{align,isMountain,view}).filter(e=>e.at>=ctx.start&&e.at<ctx.start+DAY);
   const rows=events.filter(e=>shooting.matches(e,ctx.p,isMountain)&&shapeOk(ctx,e)).map(e=>({place:placeAt(ctx,h),record:ctx.entry.record,event:e,assumedObserver:obs}));
   return {rows,events,height:h};
  })().catch(e=>{evals.delete(k);throw e;});
  evals.set(k,r);return r;
 }
 async function verify(ctx,h,accept){
  stats.verifications++;
  const result=await shooting.candidates(ctx.plan,[{place:placeAt(ctx,h),record:ctx.entry.record}],{align,isMountain,observerAt,elevationAt,ensure,viewFor:viewOf,yieldTask:deps.yieldTask,isCurrent:ctx.isCurrent});
  if(result.cancelled||!ctx.isCurrent())throw cancelled();
  return result.rows.filter(r=>accept(r)&&shapeOk(ctx,r.event)).map(r=>({...r,...(ctx.shape?{shapeType:ctx.shape.type}:{}),heightSearch:{min:ctx.range.min,max:ctx.range.max,height:h}}));
 }
 // Geometric (airless) body direction at the reference position. Refraction is bounded separately.
 function stateAt(ctx,t,h){
  const e=ctx.ground+h,k=ctx.p.body+'|'+t+'|'+ctx.place.latitude+'|'+ctx.place.longitude+'|'+e;let s=states.get(k);
  if(!s){stats.bodyStates++;const st=bodies.state(ctx.p.body,t,{latitude:ctx.place.latitude,longitude:ctx.place.longitude,elevation:e},{refraction:false});s={u:unit(st.azimuth,st.apparentAltitude),alt:st.apparentAltitude,r:st.angularRadius||0};states.set(k,s);}
  return s;
 }
 const geoUnit=p=>unit(p.longitude,p.latitude);
 async function regionOf(ctx,a,b){
  const k=ctx.geometryKey+'|'+a+'|'+b;let r=regions.get(k);if(r!==undefined)return r;
  stats.geometryBuilds++;r=(async()=>{
   const oa=observer(ctx,a),ob=observer(ctx,b),t=ctx.p.target;
   if(ctx.family==='gap'){
    const ths=[],azs=[];
    for(const o of [oa,ob]){
     const g=align.geometryFrom(o,t,{partId:ctx.o.partId,eyeM:o.eyeM});if(g){ths.push(g.angle);azs.push(g.azimuth);}if(t.rim&&typeof align.rimOutline==='function'){const rim=align.rimOutline({...o,elevation:o.elevation+o.eyeM},t);if(rim)azs.push(rim.azimuth+rim.min,rim.azimuth+rim.max);}
     const hg=(await viewOf(o,ctx.p))?.heightGeometry;if(hg)ths.push(hg.angle);
     if(t.rim){if(typeof align.rimPoints!=='function'||!terrain)return null;for(const q of align.rimPoints(t.rim))ths.push(astro.targetElevationAngle(terrain.distanceKm(o.latitude,o.longitude,q.latitude,q.longitude),o.elevation+o.eyeM,q.m,{k:atmosphere.targetK()}));}
    }
    return ths.length&&ths.every(Number.isFinite)&&azs.every(Number.isFinite)?{family:'gap',thMin:Math.min(...ths),thMax:Math.max(...ths),azimuth:azs[0],azHalf:Math.max(...azs.map(a=>Math.abs(azDiff(a,azs[0]))))}:null;
   }
   const ga=(await viewOf(oa,ctx.p))?.heightGeometry,gb=(await viewOf(ob,ctx.p))?.heightGeometry;
   if(!ga||!gb||Math.abs(azDiff(ga.azimuth,gb.azimuth))>1e-9||ga.ridge!==gb.ridge)return null;
   const facePairs=[],verts=[],centers=[ga.centerAlt,gb.centerAlt];
   if(ga.ridge){
    // Each ridge column is a maximum of terrain angles, all falling with eye height: it lies between the two ends.
    if(!mountainRidge)return null;
    const ra=await mountainRidge(oa,t),rb=await mountainRidge(ob,t),A=ra?.ridge,B=rb?.ridge;
    if(!Array.isArray(A)||!Array.isArray(B)||A.length!==B.length||A.length<2||A.some((p,i)=>Math.abs(azDiff(p[0],B[i][0]))>1e-9))return null;
    const tops=(t.parts||[]).map(x=>x.m).filter(Number.isFinite),proven=!!ra.cap&&!!rb.cap&&tops.length&&t.parts[0].m>Math.max(...tops)-summitCapM;
    const bottom=proven?Math.min(ra.cap.base,rb.cap.base):Math.min(0,ra.cap?.base??0,rb.cap?.base??0);
    const used=new Set();A.forEach((p,i)=>{if(!proven||p[1]>bottom){used.add(i);if(i)used.add(i-1);if(i<A.length-1)used.add(i+1);}});
    if(!used.size)return null;
    for(const i of used)verts.push(A[i],B[i],[A[i][0],bottom]);
    verts.push([ga.azimuth,bottom],[ga.azimuth,verts.reduce((m,v)=>Math.max(m,v[1]),-Infinity)]);
    if(!proven)centers.push(ga.angle/2,gb.angle/2,(bottom+ga.angle)/2,(bottom+gb.angle)/2);
   }else for(const [o,g] of [[oa,ga],[ob,gb]]){
    const hv=align.heightVertices(o,t,{partId:g.partId,eyeM:g.eyeM,...(g.heightM!=null?{heightM:g.heightM}:{})});
    // 2026-11-10 A detailed model (麻布台ヒルズ) has more vertices than a call may take as arguments.
    if(!hv?.vertices?.length)return null;for(const v of hv.vertices)verts.push(v);if(hv.polygons)facePairs.push(hv.polygons);
   }
   if(!centers.every(Number.isFinite))return null;
   const cLo=Math.min(...centers),cHi=Math.max(...centers),cq=(cLo+cHi)/2,project=align.viewProjector(ga.azimuth,cq);
   let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
   for(const v of verts){const xy=project(v[0],v[1]);if(!xy||!xy.every(Number.isFinite))return null;minX=Math.min(minX,xy[0]);maxX=Math.max(maxX,xy[0]);minY=Math.min(minY,xy[1]);maxY=Math.max(maxY,xy[1]);}
   if(ga.ridge){
    // Cap cut vertices interpolate in az/alt, not world coordinates. Enclose that angular rectangle too.
    const rel=verts.map(v=>azDiff(v[0],ga.azimuth)),alts=verts.map(v=>v[1]);if(rel.some(x=>Math.abs(x)>=89))return null;
    const corners=[Math.min(...rel),Math.max(...rel)].flatMap(a=>[Math.min(...alts),Math.max(...alts)].map(h=>unit(ga.azimuth+a,h))),q=unit(ga.azimuth,cq),theta=Math.max(...corners.map(v=>angle(q,v)));
    if(theta>=85)return null;
    const radius=Math.tan(theta*RAD)*DEG;
    minX=Math.min(minX,-radius);
    maxX=Math.max(maxX,radius);
    minY=Math.min(minY,-radius);
    maxY=Math.max(maxY,radius);
   }
   const thetaB=Math.max(...[[minX,minY],[minX,maxY],[maxX,minY],[maxX,maxY]].map(([x,y])=>Math.atan(Math.hypot(x,y)*RAD)*DEG));
   let boxes=null;
   if(facePairs.length===2&&facePairs[0].length===facePairs[1].length){
    const step=(maxY-minY)/32||1,bins=Array.from({length:32},()=>null);
    for(let i=0;i<facePairs[0].length;i++){
     const ps=[...facePairs[0][i],...facePairs[1][i]].map(v=>project(v[0],v[1]));if(ps.some(x=>!x))return null;
     const x0=Math.min(...ps.map(x=>x[0])),x1=Math.max(...ps.map(x=>x[0])),y0=Math.min(...ps.map(x=>x[1])),y1=Math.max(...ps.map(x=>x[1]));
     const lo=Math.max(0,Math.min(31,Math.floor((y0-minY)/step))),hi=Math.max(0,Math.min(31,Math.floor((y1-minY)/step)));
     for(let k=lo;k<=hi;k++){const b=bins[k];bins[k]={minX:Math.min(b?.minX??Infinity,x0),maxX:Math.max(b?.maxX??-Infinity,x1),minY:minY+k*step,maxY:minY+(k+1)*step};}
    }
    boxes=bins.filter(Boolean);
   }
   return {boxes,family:'overlap',qc:unit(ga.azimuth,cq),project,delta:(cHi-cLo)/2,bbox:{minX,maxX,minY,maxY},thetaB};
  })().catch(e=>{regions.delete(k);throw e;});
  regions.set(k,r);return r;
 }
 function groupOf(members){
  const ref=members[0],grounds=members.map(m=>m.ground);
  return {ref,members,observers:members.map(m=>({latitude:m.place.latitude,longitude:m.place.longitude})),groundMin:Math.min(...grounds),groundMax:Math.max(...grounds),
   // Local frames of two places differ by at most |Δlat|+|Δlon|; the Moon's parallax adds distance/356000km.
   spread:members.map(m=>Math.abs(m.place.latitude-ref.place.latitude)+Math.abs(m.place.longitude-ref.place.longitude)+angle(geoUnit(ref.place),geoUnit(m.place))*RAD*EARTH_KM/MOON_KM*DEG)};
 }
 // Can any member, at any lattice height in [a,b] and any instant in [t1,t2], meet the normal match condition?
 function leafTest(group,list,a,b,t1,t2){
  stats.leafTests++;
  const ref=group.ref,s=[stateAt(ref,t1,a),stateAt(ref,t2,a),stateAt(ref,t1,b),stateAt(ref,t2,b)],C=s[0].u;
  const rad=Math.max(...s.map(x=>angle(C,x.u))),chordA=angle(s[0].u,s[1].u),chordB=angle(s[2].u,s[3].u),chord=Math.max(chordA,chordB);
  // A short diurnal arc stays within half its chord of the chord; the Moon's parallax is height/356000km.
  const base=rad+chord/2+(group.groundMax-group.groundMin+(b-a))/(MOON_KM*1000)*DEG;
  const r=Math.max(...s.map(x=>x.r))*(1+1e-6),eMax=Math.max(...group.spread),xC=altOf(C),xLo=xC-base-eMax-r,xHi=xC+base+eMax+r;
  const sides=new Set();for(const [p,q,c] of [[s[0],s[1],chordA],[s[2],s[3],chordB]]){const d=q.alt-p.alt;if(d>c/2)sides.add('rise');else if(d<-c/2)sides.add('set');else{sides.add('rise');sides.add('set');}}
  const all={members:list.map((_,i)=>i),sides};
  if(Math.max(Math.abs(xLo),Math.abs(xHi))>=88)return all;
  const azHalf=Math.min(180,(base+eMax+r)/Math.cos(Math.max(Math.abs(xLo),Math.abs(xHi))*RAD));
  const rb=atmosphere.refractionBounds({xLo,xHi,msLo:t1,msHi:t2,h0Lo:group.groundMin+a,h0Hi:group.groundMax+b,observers:group.observers,azMid:azOf(C),azHalf});
  if(!rb)return all;
  // Raising every altitude by c changes lengths by at most max(1,cos c − tan(alt)·sin c) over the cap.
  const c=(rb.lo+rb.hi)/2,f=Math.max(1,Math.cos(c*RAD)-Math.tan(xLo*RAD)*Math.sin(c*RAD),Math.cos(c*RAD)-Math.tan(xHi*RAD)*Math.sin(c*RAD));
  const Capp=unit(azOf(C),xC+c),span=2*r+(rb.hi-rb.lo),members=[];
  for(let i=0;i<list.length;i++){
   const reg=list[i];if(!reg){members.push(i);continue;}
   const radApp=(base+group.spread[i]+r)*f+(rb.hi-rb.lo)/2+1e-9;
   if(reg.family==='gap'){
    if(Math.abs(azDiff(azOf(C),reg.azimuth))>reg.azHalf+azHalf+1e-6)continue;
    const lo=altOf(Capp)-radApp,hi=altOf(Capp)+radApp,tol=Math.max(1/60,.2*r)+1e-12;
    if(hi-reg.thMin<-tol||lo-reg.thMax>tol)continue;members.push(i);continue;
   }
   // Horizontal extent of the normal projected ellipse is ALWAYS tan(radius),
   // even when its vertical limb ratio is large near the projector horizon.
   // Test the homogeneous x coordinate before division so a horizon crossing
   // cannot turn an unrelated azimuth into an unbounded false possibility.
   const az=azOf(reg.qc)*RAD,right=[Math.cos(az),-Math.sin(az),0],dot=(a,b)=>a.reduce((n,x,k)=>n+x*b[k],0),eps=2*Math.sin((radApp+reg.delta)*RAD/2),den=dot(Capp,reg.qc),dHi=Math.min(1,den+eps),nx=dot(Capp,right),targetPad=reg.delta/Math.cos((reg.thetaB+reg.delta)*RAD)**2;
   if(dHi<=0)continue;
   const xlo=(reg.bbox.minX-targetPad-Math.tan(r*RAD)*DEG)*RAD,xhi=(reg.bbox.maxX+targetPad+Math.tan(r*RAD)*DEG)*RAD,products=[0,xlo*dHi,xhi*dHi];
   if(nx+eps<Math.min(...products)-1e-12||nx-eps>Math.max(...products)+1e-12)continue;
   const dLo=den-eps;
   if(dLo>0){
    const q=reg.qc,up=[-Math.sin(az)*q[2],-Math.cos(az)*q[2],Math.hypot(q[0],q[1])],ny=dot(Capp,up),ys=[(ny-eps)/dLo,(ny-eps)/dHi,(ny+eps)/dLo,(ny+eps)/dHi].map(x=>x*DEG),floor=.1*Math.tan(r*RAD)*DEG;
    if(Math.max(...ys)+floor<reg.bbox.minY-targetPad||Math.min(...ys)-floor>reg.bbox.maxY+targetPad)continue;
    if(reg.boxes&&!reg.boxes.some(box=>{
     if(Math.max(...ys)+floor<box.minY-targetPad||Math.min(...ys)-floor>box.maxY+targetPad)return false;
     const xl=(box.minX-targetPad-Math.tan(r*RAD)*DEG)*RAD,xh=(box.maxX+targetPad+Math.tan(r*RAD)*DEG)*RAD,prods=[xl*dLo,xl*dHi,xh*dLo,xh*dHi];return nx+eps>=Math.min(...prods)-1e-12&&nx-eps<=Math.max(...prods)+1e-12;
    }))continue;
   }
   const dC=angle(Capp,reg.qc);
   if(dC-radApp-reg.delta>=90)continue;           // beyond every projector hemisphere: distance is Infinity
   let thetaP=dC+radApp+reg.delta;if(thetaP>=89.9){members.push(i);continue;}
   // Plane-p length ≥ angle and ≤ angle·sec²θ. Limb midpoint (x of centre, y of limbs) may leave the limb arc by the limb span.
   const pad=span/Math.cos(thetaP*RAD)**2;
   const D=Math.max(Math.tan(r*RAD)*DEG,span/(2*Math.cos(thetaP*RAD)**2))+pad;
   let lb=dC-reg.thetaB;const xy=reg.project(azOf(Capp),altOf(Capp));
   if(xy){const {minX,maxX,minY,maxY}=reg.bbox,pd=Math.hypot(Math.max(minX-xy[0],0,xy[0]-maxX),Math.max(minY-xy[1],0,xy[1]-maxY)),ts=Math.max(Math.atan(Math.hypot(xy[0],xy[1])*RAD)*DEG,reg.thetaB);if(ts<89)lb=Math.max(lb,pd*Math.cos(ts*RAD)**2);}
   if(lb-radApp>D*(1+1e-9)+1e-12)continue;members.push(i);
  }
  return {members,sides};
 }
 async function leaves(group,a,b,from,to,ctl){
  stats.certificates++;
  const list=await Promise.all(group.members.map(m=>regionOf(m,a,b)));if(!ctl.isCurrent())throw cancelled();
  const out=[],stack=[];for(let t=from;t<to;t+=LIM.coarseMs)stack.push([t,Math.min(to,t+LIM.coarseMs)]);
  let n=0;
  while(stack.length){
   const [t1,t2]=stack.shift();
   if(++n%24===0){await yieldTask();if(!ctl.isCurrent())throw cancelled();if(ctl.deadline&&clock()>ctl.deadline)throw Error(ctl.kind==='point'?'height-limit':'shape-limit');}
   const res=leafTest(group,list,a,b,t1,t2);if(!res.members.length)continue;
   if(t2-t1<=LIM.leafMs){out.push({t1,t2,members:res.members,sides:res.sides});continue;}
   const m=Math.round((t1+t2)/2);stack.unshift([t1,m],[m,t2]);
  }
  return out;
 }
 function windowsOf(list){
  const out=[];for(const l of [...list].sort((x,y)=>x.t1-y.t1)){const w=out[out.length-1];if(w&&l.t1-w.to<=LIM.mergeMs){w.to=Math.max(w.to,l.t2);w.leaves.push(l);}else out.push({from:l.t1,to:l.t2,leaves:[l]});}
  return out;
 }
 // 2026-11-09 Exact exclusion of an overlap height band when the leaf certificate cannot prove it
 // (its refraction and 20 s time slack exceed a low sun that misses a summit by 0.2°, or a limb that passes a
 // tower's side by 0.001°). Every outline point's angle falls as the eye rises along its own azimuth, so at any
 // height in [a,b] the outline lies inside one fixed region: for a building the spherical hull of its hit
 // faces at a and b, for a mountain the ridge at a down to the lower cap base (as regionOf). The body is
 // measured to that region exactly as prepareDailyView measures it (its projector, limb midpoint, limb ratio
 // and tan(radius)), at both ends of the band and at the instants it decides at; what moves inside the band
 // (the projector centre, the body's refraction) is added before a band is dropped.
 const envelopes=lru(LIM.regions);
 function hull(points){
  const pts=points.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)).sort((a,b)=>a.x-b.x||a.y-b.y);if(pts.length<3)return pts;
  const cross=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x),lower=[],upper=[];
  for(const q of pts){while(lower.length>=2&&cross(lower[lower.length-2],lower[lower.length-1],q)<=0)lower.pop();lower.push(q);}
  for(const q of pts.slice().reverse()){while(upper.length>=2&&cross(upper[upper.length-2],upper[upper.length-1],q)<=0)upper.pop();upper.push(q);}
  return lower.slice(0,-1).concat(upper.slice(0,-1));
 }
 function envelopeOf(ctx,a,b){
  const k=ctx.geometryKey+'|envelope|'+a+'|'+b;let r=envelopes.get(k);if(r!==undefined)return r;
  r=(async()=>{
   if(ctx.family!=='overlap')return null;
   const t=ctx.p.target,ends=[a,b].map(h=>({obs:observer(ctx,h)})),regions=[];let bulge=0;
   for(const e of ends){e.eye={...e.obs,elevation:e.obs.elevation+e.obs.eyeM};e.g=align.geometryFrom(e.obs,t,{partId:ctx.o.partId,eyeM:e.obs.eyeM});if(!e.g)return null;}
   if(isMountain(t)){
    if(!mountainRidge)return null;
    const [ra,rb]=[await mountainRidge(ends[0].obs,t),await mountainRidge(ends[1].obs,t)],A=ra?.ridge,B=rb?.ridge;
    if(!Array.isArray(A)||!Array.isArray(B)||A.length!==B.length||A.length<2||A.some((p,i)=>Math.abs(azDiff(p[0],B[i][0]))>1e-9))return null;
    ends[0].centerAlt=((ra.cap?ra.cap.base:0)+ends[0].g.angle)/2;ends[1].centerAlt=((rb.cap?rb.cap.base:0)+ends[1].g.angle)/2;
    const tops=(t.parts||[]).map(x=>x.m).filter(Number.isFinite),proven=!!ra.cap&&!!rb.cap&&tops.length&&t.parts[0].m>Math.max(...tops)-summitCapM;
    const bottom=proven?Math.min(ra.cap.base,rb.cap.base):Math.min(0,ra.cap?.base??0,rb.cap?.base??0);
    // One polygon per run of columns above the bottom, with one neighbour on each side clamped to the
    // bottom: a cap cut between a column and its neighbour lies under the line joining their upper ends.
    const ref=A[0][0],top=A.map((p,i)=>[ref+azDiff(p[0],ref),Math.max(p[1],B[i][1])]),above=top.map(p=>p[1]>bottom);
    for(let i=0;i<top.length;i++){
     if(!above[i]||i&&above[i-1])continue;let j=i;while(j+1<top.length&&above[j+1])j++;
     const lo=Math.max(0,i-1),hi=Math.min(top.length-1,j+1),run=top.slice(lo,hi+1).map(p=>[p[0],Math.max(p[1],bottom)]);
     regions.push([...run,[run[run.length-1][0],bottom],[run[0][0],bottom]]);
     // The bottom is a great circle in the projector, not the altitude line: it rises by ≤ sin(2h)/2·(Δaz)²/8.
     const w=(run[run.length-1][0]-run[0][0])*RAD;bulge=Math.max(bulge,w*w/8*Math.abs(Math.sin(2*bottom*RAD))/2*DEG);
    }
   }else{
    const hits=ends.map(e=>{const out=align.towerOutline(e.obs,t,{eyeM:e.obs.eyeM,heightM:null});e.centerAlt=out?(out.viewBaseAngle+out.topAngle)/2:e.g.angle;if(!out)return [[e.g.azimuth,e.g.angle]];return out.hitPolygons?out.hitPolygons.flat():out.hitPoints||out.points||null;});
    if(hits.some(x=>!x?.length))return null;
    // Spherical hull: the planar hull in one gnomonic plane (great circles are its straight lines).
    const project=align.viewProjector(ends[0].g.azimuth,ends[0].centerAlt),all=[...hits[0],...hits[1]].map(v=>{const xy=project(v[0],v[1]);return xy?{x:xy[0],y:xy[1],v}:null;});
    if(all.some(p=>!p))return null;regions.push(hull(all).map(p=>p.v));
   }
   if(!regions.length||regions.some(poly=>!poly.length||poly.some(v=>!v.every(Number.isFinite))||Math.max(...poly.map(v=>Math.abs(v[1])))>=80)||![ends[0].centerAlt,ends[1].centerAlt].every(Number.isFinite))return null;
   for(const e of ends){e.project=align.viewProjector(e.g.azimuth,e.centerAlt);e.polygons=regions.map(poly=>poly.map(v=>e.project(v[0],v[1])));if(e.polygons.some(poly=>poly.some(v=>!v)))return null;e.c=unit(e.g.azimuth,e.centerAlt);}
   return {ends,bulge,shift:Math.abs(ends[0].centerAlt-ends[1].centerAlt)*RAD};
  })().catch(e=>{envelopes.delete(k);throw e;});
  envelopes.set(k,r);return r;
 }
 async function envelopeClear(ctx,a,b,w){
  const env=await envelopeOf(ctx,a,b);if(!env)return false;stats.envelopes=(stats.envelopes||0)+1;
  const from=w.from-20000,to=w.to+20000;if(!(to>from)||(to-from)/2000>20000)return false;
  // prepareDailyView's evaluate(): limb midpoint, limb ratio, tan(radius), in that projector.
  const measure=(e,st)=>{
   const radius=Math.tan((st.angularRadius||0)*RAD)*DEG,xy=e.project(st.azimuth,st.apparentAltitude);
   const upper=e.project(st.azimuth,st.upperAltitude??st.apparentAltitude+st.angularRadius),lower=e.project(st.azimuth,st.lowerAltitude??st.apparentAltitude-st.angularRadius);
   const limbs=Number.isFinite(st.upperRadius)&&upper&&lower,ratio=limbs&&radius>0?Math.max(.1,Math.abs(upper[1]-lower[1])/(2*radius)):1;
   return xy?{x:xy[0],y:limbs?(upper[1]+lower[1])/2:xy[1],ratio,radius}:null;
  };
  const sample=t=>{
   const states=env.ends.map(e=>bodies.state(ctx.p.body,t,e.eye)),out={t,u:unit(states[0].azimuth,states[0].apparentAltitude),up:Math.max(...states.map(st=>st.upperAltitude??st.apparentAltitude+st.angularRadius)),lower:-Infinity,at:[]};
   for(let i=0;i<2;i++){
    const e=env.ends[i],m=measure(e,states[i]),other=measure(e,states[1-i]);
    // Behind the projector the distance is Infinity: no overlap from this end's view.
    if(!m){out.at.push(null);out.lower=Math.max(out.lower,Infinity);continue;}
    let d=Infinity;for(const poly of e.polygons)d=Math.min(d,align.polygonDistance([m.x,m.y/m.ratio],poly.map(p=>[p[0],p[1]/m.ratio])));
    const th=angle(out.u,e.c)*RAD;if(th>=1.4)return {...out,lower:-Infinity};
    // Moving the projector centre by s changes plane lengths by ≤ 2 sinθ/cos³θ·s (the limb ratio as much again).
    const centre=4*(d+m.radius)*Math.sin(th)/Math.cos(th)**3*env.shift,body=other?Math.hypot(other.x-m.x,(other.y-m.y)/m.ratio):Infinity;
    out.at.push(m);out.lower=Math.max(out.lower,d-m.radius-centre-body-env.bulge/Math.cos(th)**2-1e-9);
   }
   return out;
  };
  // prepareDailyView decides an overlap only at fixed instants: the day's 10-minute samples, the crossings of
  // the target's azimuth (bisected) and 20 s steps either side of them, and 20 s steps around the nearest
  // 10-minute sample — all on the day's 20 s grid or on a crossing's. The target's azimuth does not depend on
  // the eye height, so those instants are the same at every height in the band (the Moon's parallax moves a
  // crossing by microseconds: 1 ms of motion is added). An overlap there also needs the upper limb above 0°.
  const day=ctx.start,end=day+DAY,times=new Set();
  for(let t=Math.ceil((from-day)/20000)*20000+day;t<=to;t+=20000)times.add(t);
  for(const e of env.ends){
   const azAt=t=>azDiff(bodies.state(ctx.p.body,t,e.eye).azimuth,e.g.azimuth);let previous=null;
   for(let t=day;t<=end;t+=600000){
    const diff=azAt(t);
    if(previous&&Math.abs(previous.diff)>1e-9&&(t<end||Math.abs(diff)>1e-9)&&Math.sign(diff)!==Math.sign(previous.diff)&&Math.abs(diff-previous.diff)<90){
     let lo=previous.t,hi=t;const sign=previous.diff;for(let k=0;k<28;k++){const mid=(lo+hi)/2;if(Math.sign(azAt(mid))===Math.sign(sign))lo=mid;else hi=mid;}
     const c=(lo+hi)/2;for(let k=-30;k<=30;k++){const x=c+k*20000;if(x>=from&&x<=to&&x>=day&&x<end)times.add(x);}
    }
    previous={t,diff};
   }
  }
  let n=0;
  for(const t of [...times].sort((x,y)=>x-y)){
   if(++n%128===0){await yieldTask();if(!ctx.isCurrent())throw cancelled();}
   const x=sample(t);if(x.up<=0)continue;
   const y=sample(t+1),jitter=x.at.some((m,i)=>m&&y.at[i])?Math.max(...x.at.map((m,i)=>m&&y.at[i]?Math.hypot(y.at[i].x-m.x,(y.at[i].y-m.y)/m.ratio):0)):0;
   if(!(x.lower>jitter+1e-9))return false;
  }
  return true;
 }
 // Whole-object fit uses the normal view's visual vertical centre; named parts
 // use the existing apparent limb gap. Feasibility is still the original match.
 async function fitResidual(ctx,result,accept){
  const matched=result.rows.filter(accept).map(r=>r.event),events=matched.length?matched:result.events.filter(e=>accept({event:e}));
  let center=null;if(ctx.family==='overlap'){const obs=observer(ctx,result.height);center=isMountain(ctx.p.target)?align.geometryFrom(obs,ctx.p.target,{partId:ctx.o.partId,eyeM:obs.eyeM})?.angle:(await viewOf(obs,ctx.p))?.heightGeometry?.centerAlt;}
  const values=events.map(e=>ctx.family==='overlap'?Number.isFinite(center)&&Number.isFinite(e.altitude)?e.altitude-center:null:Number.isFinite(e.gap)?e.gap:null).filter(Number.isFinite);
  return values.length?values.reduce((a,b)=>Math.abs(a)<=Math.abs(b)?a:b):null;
 }
 // A range returns verified representative heights for distinct possible time windows. Fixed mode is unchanged.
 async function solveMember(ctx,dayLeaves,issues,ctl){
  const rows=[],windows=windowsOf(dayLeaves),single=groupOf([ctx]);let checked=0;
  for(const w of windows){
   const accept=r=>r.event.at>=w.from&&r.event.at<=w.to;
   const evaluate=async h=>{await yieldTask();if(!ctl.isCurrent())throw cancelled();const x=await real(ctx,h),inside=x.events.filter(e=>e.at>=w.from&&e.at<=w.to);
   return {rows:x.rows.filter(accept),score:Math.min(Infinity,...inside.map(e=>closeness(ctx,e))),height:h,residual:await fitResidual(ctx,x,accept)};};
   const mayOverlap=async(lo,hi)=>(await leaves(single,lo,hi,w.from,w.to,ctl)).length?(await envelopeClear(ctx,lo,hi,w)?false:null):false;
   try{
    const res=await scanHeights({min:ctx.range.min,max:ctx.range.max,evaluate,mayOverlap,isCurrent:ctl.isCurrent,limit:LIM.heights});checked+=res.checked||0;
    if(res.rows?.length){
     let fit=deps.preferHeights?await deps.preferHeights({min:ctx.range.min,max:ctx.range.max,seed:res,evaluate,isCurrent:ctl.isCurrent,clock,deadline:clock()+6000}):res;
     let v=await verify(ctx,fit.height,accept);if(!v.length&&fit.height!==res.height){fit=res;v=await verify(ctx,res.height,accept);}
     if(v.length)rows.push(...v.map(row=>({...row,heightSearch:{...row.heightSearch,fit:fit.fit||'candidate',residualDeg:fit.residual??null,preferenceChecked:fit.fitChecked??0,preferenceIncomplete:!!fit.fitIncomplete}})));else issues.push({id:ctx.id,reason:'height-verify',at:w.from});
    }
    else if(res.failed)issues.push({id:ctx.id,reason:'height-limit',from:w.from,to:w.to});
   }catch(error){if(!['height-limit','shape-limit'].includes(error.message))throw error;issues.push({id:ctx.id,reason:error.message==='shape-limit'?'limit':'height-limit'});break;}
  }
  for(const h of ctx.heights){const x=await real(ctx,h);for(const r of x.rows)if(!windows.some(w=>r.event.at>=w.from&&r.event.at<=w.to)&&!rows.some(y=>y.event.side===r.event.side&&Math.abs(y.event.at-r.event.at)<3*3600000)){issues.push({id:ctx.id,reason:'height-certificate',at:r.event.at,height:h});
  const v=await verify(ctx,h,y=>Math.abs(y.event.at-r.event.at)<1000);rows.push(...v);}}
  return {rows,checked};
 }
 function makeCtx(base,entry,place,ground,shape){
  const p=base.p;
  // Prepared target geometry is independent of the day; event evaluations are not.
  // This memo remains private to one owner/revision/atmosphere job.
  const geometryKey=JSON.stringify([entry.place.id,place.latitude,place.longitude,ground,p.body,p.target,p.partId,p.limb,p.matchMode??null,atmosphere.dataKey?.()??null]);
  return {...base,entry,place,ground,shape,id:entry.place.id,heights:new Set(),geometryKey,key:geometryKey+'|'+base.start};
 }
 async function solvePoint(base,entry,range,ctl){
  const f=entry.place,ground=Number.isFinite(f.groundManualM)?f.groundManualM:Number.isFinite(f.elevation)?f.elevation:await elevationAt(f.latitude,f.longitude);
  if(!ctl.isCurrent())throw cancelled();
  if(!Number.isFinite(ground))return {rows:[],checked:0,issues:[{id:f.id,reason:'elevation'}]};
  const ctx=makeCtx({...base,range},entry,{...f},ground,null),issues=[];ctl={...ctl,kind:'point',deadline:clock()+LIM.pointMs};await real(ctx,range.min);await real(ctx,range.max);
  const ls=await leaves(groupOf([ctx]),range.min,range.max,base.start,base.start+DAY,ctl);
  const r=await solveMember(ctx,ls,issues,ctl);return {rows:r.rows,checked:r.checked,issues};
 }
 // Preserve the normal spatial solver, including crossings BETWEEN horizontal samples.
 // No negative certificate is inferred from sampled positions. An unsearched height band stays incomplete.
 async function solveShape(base,entry,range,ctl){
  if(!shooting.cleanShape(entry.place.shape))throw Error('shape-invalid');
  const deadline=clock()+LIM.shapeMs,issues=[],memo=new Map();let checked=0,bestRows=[];
  const evaluate=async height=>{
   if(memo.has(height))return memo.get(height);if(clock()>deadline)throw Error('shape-limit');
   const place={...entry.place,eyeHeightAGL:height,standAglM:height,stand:'ground'};
   const result=await shooting.candidates(base.plan,[{place,record:entry.record}],{align,isMountain,observerAt,elevationAt,ensure,viewFor:viewOf,yieldTask:deps.yieldTask,isCurrent:ctl.isCurrent});
   if(result.cancelled||!ctl.isCurrent())throw cancelled();
   stats.realEvaluations++;checked+=result.checked||0;
   if(result.failed)issues.push(...(result.issues||[{id:entry.place.id,reason:'calculation'}]));
   const rows=result.rows.map(row=>({...row,heightSearch:{min:range.min,max:range.max,height}})),values=[];
   for(const row of rows){
    const e=row.event,g=row.place.groundManualM??row.place.elevation,obs=row.assumedObserver||observerAt(row.place,g),view=await viewOf(obs,base.p),center=isMountain(base.p.target)?align.geometryFrom(obs,base.p.target,{partId:base.o.partId,eyeM:obs.eyeM})?.angle:view?.heightGeometry?.centerAlt;
    const residual=base.family==='overlap'?Number.isFinite(center)&&Number.isFinite(e.altitude)?e.altitude-center:null:Number.isFinite(e.gap)?e.gap:null;
    row.heightSearch.residualDeg=residual;if(Number.isFinite(residual))values.push(residual);
   }
   const value={rows,height,score:Infinity,residual:values.length?values.reduce((a,b)=>Math.abs(a)<=Math.abs(b)?a:b):null};memo.set(height,value);return value;
  };
  try{
   let result=await scanHeights({min:range.min,max:range.max,evaluate,isCurrent:ctl.isCurrent,limit:LIM.heights});bestRows=result.rows;
   if(result.rows?.length&&deps.preferHeights){result=await deps.preferHeights({min:range.min,max:range.max,seed:result,evaluate,isCurrent:ctl.isCurrent,clock,deadline});bestRows=result.rows;}
   if(result.failed)issues.push({id:entry.place.id,reason:'height-limit'});
   return {rows:bestRows.map(row=>({...row,heightSearch:{...row.heightSearch,fit:Number.isFinite(row.heightSearch.residualDeg)&&Math.abs(row.heightSearch.residualDeg)<=.01?'centered':result.fit==='range-edge'?'range-edge':'candidate',preferenceChecked:result.fitChecked??0,
   preferenceIncomplete:!!result.fitIncomplete}})),checked,issues};
  }catch(e){if(e.message!=='shape-limit')throw e;return {rows:bestRows,checked,issues:[...issues,{id:entry.place.id,reason:'limit'}]};}
 }
 async function candidates(plan,entries,{isCurrent=()=>true,onProgress=()=>{}}={}){
  const fixed=[],ranged=[],invalid=[];
  for(const e of entries){const r=rangeOf(e.place);if(r)ranged.push({entry:e,range:r});else if(e.place.eyeHeightRangeAGL!=null)invalid.push(e);else fixed.push(e);}
  const normal={align,isMountain,observerAt,elevationAt,ensure,viewFor:deps.fixedViewFor??viewFor,yieldTask:deps.yieldTask,isCurrent,onProgress};
  if(!ranged.length&&!invalid.length)return shooting.candidates(plan,entries,normal);
  if(ranged.length&&deps.ensureModels){await deps.ensureModels();if(!isCurrent())return {rows:[],failed:0,cancelled:true};}
  const off={rows:[],failed:0,cancelled:true};
  const out=fixed.length?await shooting.candidates(plan,fixed,normal):{rows:[],failed:0};
  if(out.cancelled||!isCurrent())return off;
  const p=shooting.conditions(plan);if(!p)return out;
  const rows=[...out.rows],issues=[...(out.issues||[]),...invalid.map(e=>({id:e.place.id,reason:'height-invalid'}))];let failed=(out.failed||0)+invalid.length,checked=out.checked||0,shaped=false;
  if(!ready()){for(const {entry}of ranged){failed++;issues.push({id:entry.place.id,reason:'height-geometry'});}return {rows,failed,issues,...(checked?{checked}:{})};}
  await ensure(p.body);if(!isCurrent())return off;
  const o=shooting.searchOptions(p,isMountain),base={plan,p,o,start:shooting.day(p.at),family:o.broad||o.partId==='__whole'?'overlap':'gap',isCurrent},ctl={isCurrent};
  for(const {entry,range} of ranged){
   await yieldTask();if(!isCurrent())return off;
   try{
    const r=entry.place.shape?(shaped=true,await solveShape(base,entry,range,ctl)):await solvePoint(base,entry,range,ctl);
    if(!isCurrent())return off;
    rows.push(...r.rows);checked+=r.checked||0;if(r.issues.length){failed++;issues.push(...r.issues);}
    onProgress({checked});
   }catch(e){
    if(e.message==='height-cancelled'||!isCurrent())return off;
    failed++;issues.push({id:entry.place.id,reason:e.message==='shape-limit'?'limit':e.message==='shape-invalid'?'invalid':e.message==='height-observer'?'height-observer':e.message==='height-limit'?'height-limit':'calculation'});
   }
  }
  if(!isCurrent())return off;
  rows.sort((a,b)=>a.event.at-b.event.at||a.place.name.localeCompare(b.place.name));
  return {rows,failed,...(issues.length?{issues}:{}),...(checked?{checked}:{}),...(shaped||out.stepM?{stepM:out.stepM||25}:{})};
 }
 return {candidates,ready,stats};
};
const scanRecordHeights=async function scanRecordHeights({min,max,evaluate,mayOverlap=async()=>null,isCurrent=()=>true,limit=48}){
 const lo=Math.round(min*10),hi=Math.round(max*10);if(!Number.isFinite(min)||!Number.isFinite(max)||lo<0||hi>7000||lo>=hi||Math.abs(lo-min*10)>1e-7||Math.abs(hi-max*10)>1e-7)throw Error('height-invalid');
 const memo=new Map();let checked=0;
 const at=async tick=>{if(!isCurrent())throw Error('height-cancelled');if(memo.has(tick))return memo.get(tick);if(checked>=limit)throw Error('height-limit');checked++;const result=await evaluate(tick/10);if(!isCurrent())throw Error('height-cancelled');memo.set(tick,result);return result;};
 const accepted=r=>Array.isArray(r?.rows)&&r.rows.length>0;
 const a=await at(lo);if(accepted(a))return {...a,checked};const b=await at(hi);if(accepted(b))return {...b,checked};
 const queue=[{lo,hi,a,b}];let incomplete=false;
 while(queue.length){
  if(!isCurrent())throw Error('height-cancelled');const item=queue.shift();if(item.hi-item.lo<=1)continue;
  const possible=await mayOverlap(item.lo/10,item.hi/10);if(!isCurrent())throw Error('height-cancelled');if(possible===false)continue;
  const mid=Math.floor((item.lo+item.hi)/2);let m;
  try{m=await at(mid);}catch(error){if(error.message==='height-limit'){incomplete=true;break;}throw error;}
  if(accepted(m))return {...m,checked};
  const children=[{lo:item.lo,hi:mid,a:item.a,b:m},{lo:mid,hi:item.hi,a:m,b:item.b}];
  queue.push(...children);queue.sort((x,y)=>Math.min(x.a?.score??Infinity,x.b?.score??Infinity)-Math.min(y.a?.score??Infinity,y.b?.score??Infinity)||(y.hi-y.lo)-(x.hi-x.lo));
 }
 return {rows:[],checked,failed:incomplete?1:0,...(incomplete?{issues:[{reason:'height-limit'}]}:{})};
};
const preferRecordHeight=async function preferRecordHeight({min,max,seed,evaluate,isCurrent=()=>true,limit=18,clock=()=>Date.now(),deadline=Infinity}){
 const lo=Math.round(min*10),hi=Math.round(max*10),memo=new Map(),valid=r=>r?.rows?.length&&Number.isFinite(r.residual),tick=h=>Math.max(lo,Math.min(hi,Math.round(h*10)));let best=seed,checked=0,incomplete=false;
 const improve=r=>{if(valid(r)&&(!valid(best)||Math.abs(r.residual)<Math.abs(best.residual)-1e-12||Math.abs(Math.abs(r.residual)-Math.abs(best.residual))<=1e-12&&r.height<best.height))best=r;};
 if(!Number.isFinite(seed?.residual))return {...seed,fit:'unavailable',fitChecked:0};
 memo.set(tick(seed.height),seed);improve(seed);
 const at=async k=>{if(!isCurrent())throw Error('height-cancelled');if(memo.has(k))return memo.get(k);if(checked>=limit||clock()>deadline){incomplete=true;return null;}checked++;const r=await evaluate(k/10);if(!isCurrent())throw Error('height-cancelled');memo.set(k,r);improve(r);return r;};
 await at(lo);await at(hi);await at(Math.floor((lo+hi)/2));
 const initial=[...memo.values()].filter(r=>Number.isFinite(r?.residual)).sort((a,b)=>a.height-b.height),
  sameSide=initial.length>=3&&initial.every(r=>r.residual>0)||initial.length>=3&&initial.every(r=>r.residual<0),
  deltas=initial.slice(1).map((r,i)=>r.residual-initial[i].residual),
  ordered=deltas.every(d=>d>=-1e-12)||deltas.every(d=>d<=1e-12);
 // These are measured fit choices, not negative/existence certificates.
 if(sameSide&&ordered&&(tick(best.height)===lo||tick(best.height)===hi))return {...best,fit:'range-edge',fitChecked:checked,fitIncomplete:incomplete};

 // A sign-changing bracket is refined to adjacent 0.1m ticks. Other intervals
 // stay eligible: discontinuous apparent limbs can make the closest tested fit differ.
 const visited=new Set();
 for(;;){
  const items=[...memo].filter(([,r])=>Number.isFinite(r?.residual)).sort((a,b)=>a[0]-b[0]),bands=[];
  for(let i=1;i<items.length;i++){const [a,A]=items[i-1],[b,B]=items[i];if(b-a<=1)continue;const k=a+':'+b;if(visited.has(k))continue;bands.push({a,b,k,sign:A.residual*B.residual<=0,score:Math.min(Math.abs(A.residual),Math.abs(B.residual))});}
  if(!bands.length||incomplete)break;
  bands.sort((a,b)=>Number(b.sign)-Number(a.sign)||a.score-b.score||(b.b-b.a)-(a.b-a.a));const band=bands[0];
  // Once a crossing has adjacent grid samples, prefer their actual verified rows.
  if(!band.sign&&items.some(([a,A],i)=>i&&a-items[i-1][0]<=1&&A.residual*items[i-1][1].residual<=0))break;
  visited.add(band.k);if(!await at(Math.floor((band.a+band.b)/2)))break;
 }
 const edge=tick(best.height)===lo||tick(best.height)===hi,fit=Number.isFinite(best.residual)&&Math.abs(best.residual)<=.01?'centered':edge?'range-edge':'closest-tested';
 return {...best,fit,fitChecked:checked,fitIncomplete:incomplete};
};
