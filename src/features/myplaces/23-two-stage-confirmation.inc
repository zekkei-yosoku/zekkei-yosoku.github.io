// The device checks one day at a time (every pair of a day, then the next day) and stops
// once the page has enough rows. The bar shows the day being checked and its pairs.
function opportunityProgress(job,s){
 if(!job.progressUi)return;
 if(job.remote){job.progressUi.update(s.checked,s.total);return;}
 const n=job.pairs.length;job.progressUi.update(Math.max(0,Math.min(n,s.index|0)),n,dayText(s.day)+'を確認中');
}
// 2026-11-26 trial（段階③b）: 2段の計算。1段目（サーバー/端末の軌道、大気差0）で拾った行を、その地点×対象×天体×記録の重ね方で
// その日を大気込みの判定（discoverySearch＝見え方・探すと同じ）で確かめる。確かめる前は「確認中」、重なれば大気込みの時刻で確定、
// 外れたら消す。大気差で日がずれる分は、軌道の行の前後の日も同じ判定で確かめて足す（足した行からさらに外へ最大3日）。
// 利用者には選ばせない。
const OPPORTUNITY_AIR_NEAR=2*3600000,OPPORTUNITY_AIR_DEPTH=3,opportunityAirMemo=new Map();
const opportunityRowAt=r=>r.spatialWindow?.fromAt??r.event.at;
// サーバーの行の pairId は端末の組の id と同じとは限らないので、地点・対象・天体・立ち位置でも引き当てる
function opportunityAirPair(job,row){
 if(row.airPairId)return job.pairs.find(p=>p.id===row.airPairId)||null;
 const same=p=>p.sourcePlaceId===(row.sourcePlaceId??row.place?.id)&&p.target?.id===row.target?.id&&p.body===row.body;
 const exact=job.pairs.find(p=>p.id===row.pairId);if(exact)return exact;
 // 立ち位置が違う組が複数あるときは近いものだけ（50m以内）。決められなければ判定しない（未確認）
 const near=job.pairs.filter(same).map(p=>[p,AstroNotesTerrain.distanceKm(p.place.latitude,p.place.longitude,row.place.latitude,row.place.longitude)+Math.abs((p.place.eyeHeightAGL??1.5)-(row.place.eyeHeightAGL??1.5))/1000]).sort((a,b)=>a[1]-b[1]);
 return near.length===1||near[0]?.[1]<=.05?near[0][0]:null;
}
function opportunityAirReset(job){const key=AstroNotesAtmosphere.dataKey();if(job.verifyAir===key&&job.verify)return;job.verifyAir=key;job.verify=new Map();job.airRows=[];job.probed=new Set();job.probeFailures=new Set();job.airTries=new Map();}
function opportunityVisibleRows(job){
 const s=job.scan.state,v=job.verify;
 return [...s.rows.filter(r=>v?.get(r.id)?.state!=='gone').map(r=>v?.get(r.id)?.row||r),...(job.airRows||[])].sort((a,b)=>opportunityRowAt(a)-opportunityRowAt(b));
}
function opportunityAirOwns(job,row){return job.scan.state.rows.includes(row)&&job.verify?.get(row.id)?.state!=='gone'||job.airRows?.includes(row)||[...(job.verify?.values()||[])].some(v=>v.row===row);}
async function opportunityAirCheck(job,pair,day){
 job.airSignature??=recordHash(job.signature);const memo=recordHash(JSON.stringify([job.airSignature,job.air,AstroNotesAtmosphere.dataKey(),store.get('sorami.aimHeights',{}),pair.id,day]));
 if(opportunityAirMemo.has(memo))return opportunityAirMemo.get(memo);
 const value=await opportunityAirSolve(job,pair,day);
 if(value&&!value.cancelled){opportunityAirMemo.set(memo,value);while(opportunityAirMemo.size>600)opportunityAirMemo.delete(opportunityAirMemo.keys().next().value);}
 return value;
}
async function opportunityAirSolve(job,pair,day){
 const plan=AstroNotesShooting.conditions({target:pair.target,body:pair.body,partId:pair.partId??null,limb:pair.limb,matchMode:pair.matchMode,at:day});
 if(!plan)return null;
 const search=globalThis.MyPlacesUI?.discoverySearch||discoverySearch;
 const r=await search({...plan,observer:null},[{place:pair.place,record:pair.record||{result:'seen'}}],()=>opportunityCurrent(job));
 if(!r||r.cancelled)return {cancelled:true};
 return r.failed?null:{rows:(r.rows||[]).filter(f=>Number.isFinite(f?.event?.at))};
}
// 見え方で開くときの重ね方は行の event から読むので、大気込みの event にも記録の重ね方を残す
// 線・範囲の地点や高さの範囲では、大気込みの結果が自分の立ち位置を持つ。見え方はその立ち位置で開く
function opportunityAirPlace(template,f){return f.place?{...template,...f.place,name:template?.name??f.place.name,id:template?.id??f.place.id}:template;}
function opportunityAirEvent(pair,base,f){return {...f.event,partId:f.event.partId??base?.partId??pair.partId??null,limb:f.event.limb||base?.limb||pair.limb||'center',matchMode:f.event.matchMode||base?.matchMode||pair.matchMode||'overlap'};}
function opportunityAirAdd(job,pair,template,found,depth,dir){
 const own=[...job.scan.state.rows.filter(r=>job.verify.get(r.id)?.state!=='gone'&&opportunityAirPair(job,r)?.id===pair.id).map(r=>job.verify.get(r.id)?.row||r),...job.airRows.filter(r=>r.airPairId===pair.id)];
 for(const f of found){
  if(own.some(r=>Math.abs(r.event.at-f.event.at)<=OPPORTUNITY_AIR_NEAR))continue;
  const row={...template,
   id:JSON.stringify([pair.id,f.event.at,'air']),
   place:opportunityAirPlace(template.place,f),
   event:opportunityAirEvent(pair,template.event,f),
   spatialWindow:f.spatialWindow,
   heightSearch:f.heightSearch??template.heightSearch,
   airOnly:true,
   airPairId:pair.id,
   airDepth:depth,
   airDir:dir};
  job.airRows.push(row);own.push(row);
 }
}
function opportunityAirTask(job){
 const s=job.scan.state,day=at=>AstroNotesShooting.day(at);
 const row=s.rows.find(r=>!job.verify.has(r.id));
 if(row)return {row};
 const inRange=d=>d>=job.start&&d<s.through;
 const probe=(r,pairId,dir,depth)=>{const d=day(r.event.at)+dir*86400000,key=pairId+'|'+d;if(job.probed.has(key)||!inRange(d))return null;
  if(s.rows.some(x=>day(x.event.at)===d&&opportunityAirPair(job,x)?.id===pairId))return null;return {probe:{pairId,template:r,day:d,dir,depth,key}};};
 for(const r of s.rows){const v=job.verify.get(r.id),pair=opportunityAirPair(job,r);if(v?.state==='unknown'||!pair)continue;for(const dir of [-1,1]){const t=probe(v.row||r,pair.id,dir,1);if(t)return t;}}
 for(const r of job.airRows){if(r.airDepth>=OPPORTUNITY_AIR_DEPTH)continue;const t=probe(r,r.airPairId,r.airDir,r.airDepth+1);if(t)return t;}
 return null;
}
// 2段目で減った分も、1段目と同じく31日分までは自動で先へ進める（全部外れても見つかるまで）
function opportunityAirExtend(job){
 const st=job.scan.state;if(!st.done||st.running||st.error||st.failures.length||!job.pairs.length||st.through>=aimCandidateSearchEnd())return;
 // 1段目より先へは31日分まで（大気込みで系統的に外れる組で、検索の終わりまで判定を続けない）
 const n=opportunityVisibleRows(job).length;if(n>=opportunityPageRows||st.through>=job.start+31*DAY)return;
 if(job.scan.extend(opportunityPageEnd(st.through),opportunityPageRows)){job.autoMore=true;void opportunityAdvance(job);}
}
// 見え方から戻った時などは、確かめた結果も一緒に戻す（全行が確認中に戻ってスクロールの位置がずれないように）
function opportunityAirRestore(job,air){if(!air||air.key!==AstroNotesAtmosphere.dataKey())return;Object.assign(job,{verifyAir:air.key,verify:new Map(air.verify),airRows:air.airRows.slice(),probed:new Set(air.probed),probeFailures:new Set(air.probeFailures),airTries:new Map()});}
function opportunityAirFailed(job){
 return !!job.probeFailures?.size||Array.from(job.verify?.values()||[]).some(result=>result.state==='unknown');
}
function opportunityVerify(job){
 if(job.verifying||!opportunityCurrent(job))return;
 opportunityAirReset(job);
 const task=opportunityAirTask(job);if(!task){opportunityAirExtend(job);return;}
 job.verifying=true;
 void (async()=>{
  let retry=false;
  try{
   if(task.row){
    const row=task.row,pair=opportunityAirPair(job,row);
    if(!pair){job.verify.set(row.id,{state:'unknown'});return;}
    const r=await opportunityAirCheck(job,pair,AstroNotesShooting.day(row.event.at));if(r?.cancelled||!opportunityCurrent(job)){retry=true;return;}
    if(!r){job.verify.set(row.id,{state:'unknown'});return;}
    const near=r.rows.filter(f=>Math.abs(f.event.at-row.event.at)<=OPPORTUNITY_AIR_NEAR).sort((a,b)=>Math.abs(a.event.at-row.event.at)-Math.abs(b.event.at-row.event.at))[0];
    job.verify.set(row.id,near?{state:'ok',row:{...row,place:opportunityAirPlace(row.place,near),event:opportunityAirEvent(pair,row.event,near),spatialWindow:near.spatialWindow??row.spatialWindow,heightSearch:near.heightSearch??row.heightSearch}}:{state:'gone'});
    opportunityAirAdd(job,pair,row,r.rows,0,0);
   }else{
    const t=task.probe,pair=job.pairs.find(p=>p.id===t.pairId);if(!pair){job.probed.add(t.key);return;}
    const r=await opportunityAirCheck(job,pair,t.day);if(r?.cancelled||!opportunityCurrent(job)){retry=true;return;}
    job.probed.add(t.key);if(r)opportunityAirAdd(job,pair,t.template,r.rows,t.depth,t.dir);else job.probeFailures.add(t.key);
   }
  }catch(error){if(task.row)job.verify.set(task.row.id,{state:'unknown'});else{job.probed.add(task.probe.key);job.probeFailures.add(task.probe.key);}globalThis.AstroNotesErrors?.note('records.opportunity-air',error);}
  finally{
   job.verifying=false;
   // 中止された判定は数回までだけやり直す（同じ行で回り続けない）
   const key=task.row?task.row.id:task.probe.key,tries=retry?(job.airTries.get(key)||0)+1:0;if(retry)job.airTries.set(key,tries);
   if(tries>3){if(task.row&&!job.verify.has(key))job.verify.set(key,{state:'unknown'});if(task.probe){job.probed.add(key);job.probeFailures.add(key);}}
   if(opportunityCurrent(job)){job.verifyRev=(job.verifyRev||0)+1;opportunityDraw(job);}
  }
 })();
}
// Confirmed and pending rows commit together. A fast scan queues only the newest
// projection while one render completes; progress cannot repeatedly cancel it.
function opportunityDraw(job){
 if(!opportunityCurrent(job)||!opportunityDom)return;
 const d=opportunityDom,s=job.scan.state;
 // 検査で一覧の仕組みだけを確かめる時は2段目を止める（'off'）。利用者の切替ではない
 const air=globalThis.AstroNotesOpportunityAir!=='off';if(air)opportunityVerify(job);
 const rows=air?opportunityVisibleRows(job):s.rows,drawn=s.rows.length+'|'+(air?job.verifyRev||0:'off');
 d.modelNotice.hidden=!job.pairs.length||job.prechecking;
 d.reachNotice.hidden=!job.excluded?.length||!job.pairs.length;
 if(!d.reachNotice.hidden)d.reachNotice.textContent=`天体の軌道が届かない ${job.excluded.length}組は探索を省きました。`;
 d.host.setAttribute('aria-busy',String(s.running&&!s.done||!!job.rendering||!!job.autoMore||!!job.verifying));
 if(d.rendered<0){d.list.replaceChildren();d.rendered=0;d.lastDay=null;}
 const pending=!s.done&&!job.remote?s.pending||[]:[];
 if(d.rendered!==drawn||job.pendingDrawn!==pending.length){d.rendered=drawn;job.pendingDrawn=pending.length;
  opportunityRenderRows(d.list,[...rows,...pending],job,new Set(air?rows.filter(r=>r.airOnly||job.verify?.get(r.id)?.state==='ok'):rows));}
 const failures=s.failures.length+job.unavailable;
 const airFailed=air&&opportunityAirFailed(job),airPending=air&&job.verifying;
 d.notice.textContent=opportunityNotice;
 if(s.error){job.progressUi=null;d.status.textContent=s.error.message||'サーバーに接続できません。再試行してください。';}
 else if(job.prechecking){job.progressUi=null;d.status.textContent='天体が届く方角か確認しています…';}
 else if(!s.done&&(job.remote||job.pairs.length)){
  if(job.progressUi?.node.parentNode!==d.status)job.progressUi=showRecordProgress(d.status,job.remote?'サーバーで確認中':'確認中','組');
  opportunityProgress(job,s);
 }else{
  job.progressUi=null;d.status.textContent=!job.pairs.length?(!opportunityFilters.allTargets&&!opportunityFilters.targets.length?'対象を選び直してください。':job.unavailable?(job.policyUnavailable?'撮影地点の高さや重ね方を確認してください。':job.accessUnavailable===job.unavailable?'現在の権限では、この組み合わせを確認できません':'対象の登録を確認してください。'):
  job.excluded?.length?`${[...new Set(job.excluded.map(p=>AstroNotesBodies.definition(p.body).name))].join('・')}の軌道が対象に届く範囲にないため、重なる日はありません。`:
  'この組み合わせで確認できる記録がありません。撮影地点に対象を登録すると表示します。'):
  failures?(s.failures.length?'確認できなかった組み合わせがあります':job.accessUnavailable===job.unavailable?'現在の権限では確認できない組み合わせがあります':'対象の登録を確認してください。'):
  airPending?'大気差を確認しています…':airFailed?'大気差を確認できなかった日があります':
  rows.length?'':'確認した期間に重なる組み合わせはありません';
 }
 const coverage=failures||s.error||airFailed?'まで探索':airPending?'まで探索（大気差を確認中）':'まで確認';
 d.through.textContent=job.pairs.length&&s.through>job.start?opportunityDateAt(s.through-1).replaceAll('-','/')+coverage:'';
 d.retry.hidden=!s.done||airPending||(!s.failures.length&&!s.error&&!job.displayError&&!airFailed);
 d.more.hidden=job.prechecking||!job.pairs.length||s.done&&s.through>=aimCandidateSearchEnd();
 d.more.disabled=!s.done||s.running||!!s.error;d.more.textContent=s.running?'計算中…':'さらに先を探す';
 // 2026-11-13 戻した位置は少しの間覚えておく。戻した直後に一覧が作り直されると、一瞬短くなったページにブラウザが位置を詰めていた（WebKitで292→220）
 if(opportunityRestore!==null&&opportunityRestoreUntil&&performance.now()>opportunityRestoreUntil){opportunityRestore=null;opportunityRestoreUntil=0;}
 if(opportunityRestore!==null&&(s.done||document.scrollingElement.scrollHeight-innerHeight>=opportunityRestore)){const top=opportunityRestore;if(!opportunityRestoreUntil)opportunityRestoreUntil=performance.now()+1500;
  requestAnimationFrame(()=>{if(opportunityActive()&&opportunityRestore===top&&Math.abs(scrollY-top)>=1)scrollTo(0,top);});}
}
async function opportunityAdvance(job){
 if(!job||!opportunityCurrent(job)||job.scan.state.running)return;
 await job.scan.advance();if(!opportunityCurrent(job)){if(opportunityJob===job&&opportunityActive()&&job.air!==opportunityAirKey(job.remote)){opportunityCancel();renderOpportunities();}return;}
 if(job.scan.state.cancelled){opportunityCancel();renderOpportunities();return;}
 if(job.remote&&job.scan.state.done&&!job.scan.state.error&&job.restoreThrough>job.scan.state.through&&job.scan.extend(opportunityPageEnd(job.scan.state.through))){void opportunityAdvance(job);return;}
 // 2026-11-25 空の週で止めない。1件も無ければ見つかるまで、少なければ31日分までは自動で先へ進める
 {const st=job.scan.state,few=!st.rows.length||st.rows.length<opportunityPageRows&&st.through<job.start+31*DAY;
  if(st.done&&!st.error&&!st.failures.length&&job.pairs.length&&st.through<aimCandidateSearchEnd()&&few&&job.scan.extend(opportunityPageEnd(st.through),opportunityPageRows)){
   job.autoMore=true;opportunityDraw(job);void opportunityAdvance(job);return;}
  job.autoMore=false;}
 if(job.scan.state.done)opportunityRemember(job);
 opportunityDraw(job);
}
function renderOpportunities(retryEnd){
 recordSearchReset();
 const owner=auth?.token;
 if(opportunityOwner!==owner||opportunityOwnerId!==auth?.loginId){if(opportunityOwnerId&&opportunityOwnerId!==auth?.loginId){opportunityBackgroundFlight=null;opportunityDeviceFlights.clear();opportunityDeviceForget();}opportunityCancel(true);opportunityServer.cancel();opportunityWarmupKey='';
 opportunityOwner=owner;opportunityOwnerId=auth?.loginId;opportunityDateChosen=false;opportunityEntry=null;opportunityTargetSync=null;opportunityFilters={date:opportunityDateAt(Date.now()),bodies:['sun','moon'],allBodies:false,targets:[],allTargets:true,places:[],allPlaces:true,placeId:''};}
 if(!opportunityActive()){
 if(!document.hidden&&!opportunityHasReturn())opportunityEntry=null;
 el('recordsView')?.removeAttribute('data-place-list');if(opportunityAllowed())setTimeout(opportunityWarmup,0);opportunityClosePicker();if(opportunityJob)opportunityCancel();if(opportunityHost?.firstChild){opportunityHost.replaceChildren();opportunityDom=null;}return;}
 if(!opportunityDateChosen){opportunityFilters.date=opportunityDateAt(Date.now());opportunityDateChosen=true;}
 if(!opportunityBuild())return;
 opportunityPermittedBodies=AstroNotesBodies.definitions.filter(b=>aimTargetList().some(t=>AstroNotesAccess.canFrame(toolAllowed,t.id,b.id))).map(b=>b.id);if(opportunityFilters.allBodies)opportunityFilters.bodies=opportunityPermittedBodies.slice();
 if(opportunityPicker&&opportunityPicker.signature!==opportunityPickerKey(opportunityPicker.kind)){opportunityClosePicker();opportunityNotice='登録内容や利用条件が変わりました。選択を開き直してください。';}
 const signature=opportunitySignature(),d=opportunityDom,{pairs:allPairs,unavailable}=opportunityPairSet(signature,opportunityFilters.bodies),available=opportunityPairSet(signature,opportunityPermittedBodies);
 opportunityPlaces=[...new Map([...available.pairs.map(p=>[p.sourcePlaceId,p.place.name]),...available.unavailable.map(p=>[p.placeId,placeOf(p.placeId)?.name||'撮影地点'])]).entries()];
 opportunityTargets=[...new Map([...available.pairs.map(p=>[p.target.id,p.target.name]),...available.unavailable.map(p=>[p.targetKey,resolveTarget(p.targetKey)?.name||'対象'])]).entries()].sort((a,b)=>a[1].localeCompare(b[1],'ja'));
 if(opportunityTargetSync!==recordsTargetFilter){opportunityTargetSync=recordsTargetFilter;const one=recordsTargetFilter&&opportunityTargets.some(([id])=>id===recordsTargetFilter);opportunityFilters={...opportunityFilters,targets:one?[recordsTargetFilter]:[],allTargets:!one};}
 if(opportunityFilters.allTargets)opportunityFilters.targets=opportunityTargets.map(([id])=>id);else opportunityFilters.targets=opportunityFilters.targets.filter(id=>opportunityTargets.some(([key])=>key===id));
 if(opportunityFilters.placeId&&!opportunityPlaces.some(([id])=>id===opportunityFilters.placeId))opportunityFilters.placeId='';
 opportunityPlaces.sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'ja'));if(!Array.isArray(opportunityFilters.places))opportunityFilters={...opportunityFilters,places:[],allPlaces:true};
 if(!opportunityFilters.allPlaces){const kept=opportunityFilters.places.filter(id=>opportunityPlaces.some(([key])=>key===id));opportunityFilters={...opportunityFilters,places:kept,allPlaces:!kept.length};}
 if(opportunityFilters.allPlaces)opportunityFilters.places=opportunityPlaces.map(([id])=>id);
 const scopeName=opportunityPlaces.find(([id])=>id===opportunityFilters.placeId)?.[1];d.scope.hidden=!scopeName;d.period.hidden=!!scopeName;
 d.host.classList.toggle('record-opportunity-place-mode',!!scopeName);el('recordsView')?.toggleAttribute('data-place-list',!!scopeName);d.scopeName.textContent=scopeName?scopeName+'の重なる日':'';
 d.body.textContent=opportunityFilterLabel('bodies');d.target.textContent=opportunityFilterLabel('targets');d.body.dataset.values=JSON.stringify(opportunityFilters.bodies);d.target.dataset.values=JSON.stringify(opportunityFilters.targets);d.body.disabled=!opportunityPermittedBodies.length;
 d.target.disabled=!opportunityTargets.length;d.place.textContent=opportunityFilterLabel('places');d.place.dataset.values=JSON.stringify(opportunityFilters.places);d.place.disabled=!opportunityPlaces.length;d.place.closest('.record-opportunity-filter').hidden=!!scopeName;
 d.date.value=opportunityFilters.date;d.dateLabel.textContent=opportunityFilters.date.replaceAll('-','/')+'から';d.date.min='1900-01-01';d.date.max='2100-12-31';d.today.hidden=opportunityFilters.date===opportunityDateAt(Date.now());
 const [start]=opportunityBounds(opportunityFilters.date),end=Number.isFinite(retryEnd)?retryEnd:opportunityPageEnd(start),key=JSON.stringify([signature,opportunityFilters]);
 if(opportunityJob?.key===key&&opportunityCurrent(opportunityJob)){opportunityDraw(opportunityJob);return;}
 opportunityCancel();d.list.replaceChildren();d.rendered=-1;
 const includesPlace=p=>opportunityFilters.targets.includes(p.target?.id??p.targetKey)&&(opportunityFilters.placeId?(p.sourcePlaceId??p.placeId)===opportunityFilters.placeId:opportunityFilters.allPlaces||opportunityFilters.places.includes(p.sourcePlaceId??p.placeId)),
  pairs=allPairs.filter(includesPlace),
  missing=unavailable.filter(includesPlace).length;
 const scanStart=start,job={remote:opportunityServer.state.enabled!==false,key,signature,owner,loginId:auth?.loginId,generation:accessState.generation,epoch:opportunityEpoch.ticket(),inputEpoch:opportunityInputEpoch.ticket(),revision:version,
 air:opportunityAirKey(opportunityServer.state.enabled!==false),pairs,unavailable:missing,accessUnavailable:unavailable.filter(p=>includesPlace(p)&&p.reason==='access').length,policyUnavailable:unavailable.filter(p=>includesPlace(p)&&['height','alignment'].includes(p.reason)).length,
 start:scanStart,placeMode:!!opportunityFilters.placeId,prechecking:!!pairs.length,excluded:[]};opportunityJob=job;
 job.controller=new AbortController();
 job.scan={state:{day:start,end,through:start,rows:[],pending:[],failures:[],checked:0,total:0,done:false,running:true,error:null},cancel:()=>job.controller.abort()};
 opportunityDraw(job);void opportunityStart(job,end,retryEnd);
}
async function opportunityStart(job,end,retryEnd){
 try{
  const resolveOrbit=()=>opportunityFilterOrbit(job.pairs,()=>opportunityCurrent(job));
  const finishOutside=filtered=>{
   if(filtered.remaining.length||!filtered.excluded.length)return false;
   job.pairs=[];job.excluded=filtered.excluded;job.prechecking=false;job.remote=false;
   Object.assign(job.scan.state,{done:true,running:false});opportunityDraw(job);return true;
  };
  // Immutable target heights do not depend on the server preferences.
  let filtered=null;
  if(job.pairs.length&&job.pairs.every(p=>!p.target.parts?.some(part=>part.adjustable))){
   filtered=await resolveOrbit();
   if(!filtered||finishOutside(filtered))return;
  }
  const prefs=await opportunityServer.ready();if(opportunityJob!==job||job.controller.signal.aborted||!opportunityActive()||job.owner!==auth?.token||job.loginId!==auth?.loginId||job.generation!==accessState.generation)return;
  // Applying an existing account preference can change targets and the cache
  // signature. Rebuild pair metadata before accepting any server results.
  if(job.signature!==opportunitySignature()){opportunityCancel();renderOpportunities(retryEnd);return;}
  filtered??=await resolveOrbit();
  if(!filtered||finishOutside(filtered))return;
  job.pairs=filtered.remaining;job.excluded=filtered.excluded;job.prechecking=false;
  job.remote=prefs.enabled&&!job.excluded.length;job.air=opportunityAirKey(job.remote);
  if(job.remote){const cached=opportunityCache.get(job.key);if(cached?.remote){job.restoreThrough=cached.through;opportunityAirRestore(job,cached.air);opportunityCache.delete(job.key);
  }job.scan=createServerOpportunityScan({api:(...args)=>apiTransport(...args),start:job.start,end,bodies:opportunityFilters.bodies.slice(),placeIds:opportunityFilters.placeId?[opportunityFilters.placeId]:opportunityFilters.allPlaces?null:opportunityFilters.places.slice(),
  targetIds:opportunityFilters.allTargets?null:opportunityFilters.targets.slice(),sourceRev:prefs.sourceRev,isCurrent:()=>opportunityCurrent(job),
  onStart:()=>opportunityDraw(job),onDay:()=>opportunityDraw(job),onProgress:()=>opportunityDraw(job)});}
  else{
   const solve=(pair,day,isCurrent)=>opportunityDeviceSolve(pair,day,{isCurrent});
   job.scan=createOpportunityScan({pairs:job.pairs,start:job.start,end,notBefore:job.start,pageRows:Number.isFinite(retryEnd)?Infinity:opportunityPageRows,solve,ahead:()=>opportunityEngineSlots()*2,isCurrent:()=>opportunityCurrent(job),yieldTask:recordSearchYield,onStart:()=>opportunityDraw(job),
   onDay:()=>opportunityDraw(job),onProgress:s=>{if(!opportunityCurrent(job))return;opportunityProgress(job,s);if(s.pending.length!==job.pendingDrawn)opportunityDraw(job);}});
   const cached=opportunityCache.get(job.key);if(cached?.state){opportunityCache.delete(job.key);Object.assign(job.scan.state,cached.state,{running:false,cancelled:false});opportunityAirRestore(job,cached.air);opportunityDraw(job);}
  }
  if(!job.scan.state.done)void opportunityAdvance(job);
 }catch(error){
  if(opportunityJob!==job||job.controller.signal.aborted||!opportunityActive()||job.owner!==auth?.token||job.loginId!==auth?.loginId||job.generation!==accessState.generation||!opportunityEpoch.current(job.epoch)||!opportunityInputEpoch.current(job.inputEpoch)||job.revision!==version)return;
  // The GET may have applied the account's target heights before a migration
  // CAS failed. Keep that error visible instead of leaving the old key loading.
  job.air=opportunityAirKey(job.remote);job.signature=opportunitySignature();job.prechecking=false;Object.assign(job.scan.state,{running:false,done:true,error});opportunityDraw(job);
 }

}
function returnFromOpportunityList(){
 if(!opportunityActive())return false;
 const id=opportunityFilters.placeId,entry=opportunityEntry,owner=auth?.token,generation=accessState.generation;
 if(!id&&!entry?.external)return false;
 opportunityEntry=null;
 if(entry?.external){navigationHistory.goBack();return true;}
 opportunityFilters={...opportunityFilters,placeId:''};
 setNotebookTab('points');
 requestAnimationFrame(()=>{
  if(!viewState.records||el('recordsView').dataset.tab!=='points'||auth?.token!==owner||accessState.generation!==generation)return;
  const row=document.querySelector(`[data-notebook-place="${CSS.escape(id)}"]`);
  if(entry?.placeId!==id){row?.scrollIntoView({block:'center'});return;}
  window.scrollTo(0,entry.top);
  const saved=entry.detail&&placeOf(id);
  if(saved){
   openPlace(saved,'records');
   sheetState.bodies=entry.detail.bodies;
   for(const check of sheet.querySelectorAll('[data-planning-body]'))check.checked=sheetState.bodies.includes(check.value);
   el('myPlaceDetails').open=entry.detail.details;
   el('myPlacePlanning').open=true;
   sheet.scrollTop=entry.detail.top;
   el('myPlaceFind').focus({preventScroll:true});
  }else row?.parentElement.querySelector('.journey-place-find')?.focus({preventScroll:true});
 });
 return true;
}
function beginOpportunityBack(){
 const entry=opportunityEntry,id=opportunityFilters.placeId,owner=auth?.token,generation=accessState.generation;
 if(!opportunityActive()||(!id&&!entry?.external))return null;
 return ()=>opportunityActive()&&opportunityEntry===entry&&opportunityFilters.placeId===id&&auth?.token===owner&&
  accessState.generation===generation&&!document.querySelector('dialog[open],#toolsMenu.on:not([hidden])')&&returnFromOpportunityList();
}
function openOpportunityList(placeId='',bodies=null,{targets=null,date=null}={}){
 if(!opportunityAllowed())return;
 // 地点から来たときは、その地点に絞る。対象は撮影地点の一覧の絞り込みのまま（次の描画で引き継ぐ）
 // 2026-11-26 trial（段階③）: 探すからは今の条件（天体・対象・日）で絞って開く。地点はすべて
 const validDate=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date);
 // 持ち主が替わった直後の描画で既定に戻されないよう、先にその切り替えを済ませておく
 if(opportunityOwner!==auth?.token||opportunityOwnerId!==auth?.loginId)renderOpportunities();
 // 対象1つで来たときは、撮影地点の一覧の対象も合わせる（選択画面で選んだときと同じ）
 if(targets?.length===1&&recordsTargetFilter!==targets[0]){recordsTargetFilter=targets[0];renderRecordsHub();}
 opportunityOpenSeq.cancel();opportunityNotice='';opportunityTargetSync=targets?.length?recordsTargetFilter:null;opportunityFilters={...opportunityFilters,placeId:placeId||'',...(placeId?{date:opportunityDateAt(Date.now())}:{}),
 ...(bodies?.length?{bodies:bodies.filter(b=>AstroNotesBodies.definition(b)),allBodies:false}:{}),...(targets?.length?{targets:targets.slice(),allTargets:false,places:[],allPlaces:true}:{}),...(validDate?{date}:{})};
 if(validDate)opportunityDateChosen=true;opportunityCancel();
 const external=!viewState.records;
 const detail=placeId&&sheet?.open&&sheetState.ctx==='records'&&sheetState.place.id===placeId
  ?{bodies:sheetState.bodies.slice(),details:el('myPlaceDetails').open,top:sheet.scrollTop}:null;
 const entry=external||placeId?{external,placeId,top:scrollY,detail}:null;
 if(sheet?.open)sheet.close();setNotebookTab('opportunities');if(external)navigationHistory.pushRoute('#/records');
 opportunityEntry=entry;renderOpportunities();
 requestAnimationFrame(()=>{el('recordOpportunities')?.scrollIntoView({block:'start'});el(placeId?'recordOpportunityScopeClear':'recordOpportunityTarget')?.focus({preventScroll:true});});
}
async function openOpportunity(row,job){
 if(!opportunityCurrent(job)){renderOpportunities();return;}if(!opportunityAirOwns(job,row)&&!job.scan.state.pending?.includes(row)||!AstroNotesAccess.canFrame(toolAllowed,row.target.id,row.body))return;
 opportunityNotice='';const ticket=opportunityOpenSeq.next(),owner=auth?.token,loginId=auth?.loginId,generation=accessState.generation,signature=job.signature,top=scrollY;
 try{
  await AstroNotesAssets.ensureModels();
  if(!opportunityOpenSeq.current(ticket)||!opportunityCurrent(job))return;
  opportunityReturn={owner,loginId,generation,signature,top,ticket};navigationHistory.pushRoute('#/explore');await SkyMapUI.open();
  if(!opportunityOpenSeq.current(ticket)||owner!==auth?.token||loginId!==auth?.loginId||!globalThis.TrialExplore?.active())return;if(generation!==accessState.generation||signature!==opportunitySignature())throw Error('conditions changed');
  SkyMapUI.setTarget(row.target.id);if(SkyMapUI.selectionState()?.target?.id!==row.target.id)throw Error('target unavailable');
  const body=el('skyMapBody');body.value=row.body;body.dispatchEvent(new Event('change',{bubbles:true}));SkyMapUI.setAlignment(row.event.partId??matchOpts(row.target).partId,row.event.limb||'center',row.event.matchMode||'overlap');SkyMapUI.setObserver(AstroNotesShooting.savedObserver(row.place));
  SkyMapUI.setTime(row.event.at);TrialExplore.render();
  if(!SkyMapUI.selectCandidate(row,contextOf(SkyMapUI.selectionState()),AstroNotesCandidatePicker.previewFor(row)))throw Error('candidate unavailable');
 }catch{if(!opportunityOpenSeq.current(ticket)||owner!==auth?.token||loginId!==auth?.loginId)return;
  opportunityNotice='条件が変わったか、見え方を開けませんでした。もう一度お試しください。';if(opportunityReturn?.ticket===ticket){opportunityRestore=top;opportunityRestoreUntil=0;opportunityReturn=null;opportunityNotice='条件が変わったか、見え方を開けませんでした。もう一度お試しください。';
 if(globalThis.TrialExplore?.active())navigationHistory.goBack();}renderOpportunities();}
}
function opportunityHasReturn(){return !!opportunityReturn&&opportunityReturn.owner===auth?.token&&opportunityReturn.loginId===auth?.loginId&&opportunityReturn.generation===accessState.generation;}
function opportunityReturnFromPreview(){if(!opportunityHasReturn()||!globalThis.TrialExplore?.active())return false;opportunityRestore=opportunityReturn.top;opportunityRestoreUntil=0;opportunityReturn=null;navigationHistory.goBack();return true;}
for(const type of ['pointerdown','wheel','touchstart','keydown'])el('recordOpportunities').addEventListener(type,()=>{opportunityRestore=null;opportunityRestoreUntil=0;},{passive:true});
const opportunityWatch=new MutationObserver(()=>{renderOpportunities();});opportunityWatch.observe(el('recordsView'),{attributes:true,attributeFilter:['hidden','data-tab']});
document.addEventListener('astronotes-records-change',()=>{if(!opportunityActive())setTimeout(opportunityWarmup,0);if(opportunityJob?.remote&&opportunityJob.signature===opportunitySignature())return;
opportunityInputEpoch.cancel();if(opportunityActive())renderOpportunities();});document.addEventListener('visibilitychange',renderOpportunities);document.addEventListener('astronotes-opportunity-input',()=>{if(opportunityApplyingPreferences)return;
if(opportunityJob?.remote&&opportunityJob.air===opportunityAirKey(true))return;opportunityInputEpoch.cancel();if(opportunityActive())renderOpportunities();});document.addEventListener('astronotes-opportunity-settings',()=>{if(opportunityApplyingPreferences)return;
const key=JSON.stringify(opportunityListSettings()),changed=key!==opportunityListSettingsKey;opportunityListSettingsKey=key;if(changed)opportunityServer.changed();if(!changed&&opportunityServer.state.enabled===true)return;opportunityInputEpoch.cancel();opportunityWarmupKey='';
if(opportunityActive())renderOpportunities();else opportunityWarmup();});window.addEventListener('focus',renderOpportunities);
window.addEventListener('pagehide',()=>{if(opportunityJob)opportunityCancel();});window.addEventListener('pageshow',renderOpportunities);
window.addEventListener('hashchange',()=>{if(viewState.records&&opportunityHasReturn()){opportunityRestore=opportunityReturn.top;opportunityRestoreUntil=0;opportunityReturn=null;}else if(!viewState.records&&!globalThis.TrialExplore?.active())opportunityReturn=null;renderOpportunities();});
setTimeout(()=>{startupSessionReady.then(opportunityWarmup);},0);
