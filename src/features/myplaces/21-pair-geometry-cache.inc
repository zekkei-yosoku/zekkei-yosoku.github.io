// Geometry belongs to the registered pair. Cache by its effective geometry
// and the refraction context, so edits and late sync cannot reuse a stale veto.
const opportunityReachMemo=new Map();
function opportunityOutsideOrbit(pair){
 const {place,target,body}=pair,S=AstroNotesShooting,limit=S.reachLimit(body);
 if(limit===null||!S.point(place)||!S.point(target))return Promise.resolve(false);
 const signature=JSON.stringify([place.latitude,place.longitude,place.elevation,place.groundManualM,place.eyeHeightAGL,
  place.eyeHeightRangeAGL,place.shape,target,body,pair.partId,pair.matchMode,AstroNotesAtmosphere.dataKey()]);
 return recordBounded(opportunityReachMemo,signature,()=>{
  const check=async()=>{
   const range=RecordHeight.range(place.eyeHeightRangeAGL),eye=place.eyeHeightAGL??1.5;
   if((place.eyeHeightRangeAGL&&!range)||!Number.isFinite(eye)||eye<0||eye>700)return false;
   const stored=place.groundManualM??place.elevation;
   const groundKnown=Number.isFinite(stored)&&stored>=-500&&stored<=9000;
   const shape=place.shape?S.cleanShape(place.shape):null;
   if(place.shape&&!shape)return false;
   const opts=S.searchOptions(pair,aimIsMountain);
   // A legacy or explicit point contact uses the selected part coordinate.
   if(opts.pointOnly||!opts.broad&&opts.partId!=='__whole'&&!target.rim){
    const part=target.parts?.find(p=>p.id===opts.partId)||target.parts?.[0];
    if(!part)return false;
    const groundMin=shape||!groundKnown?-1000:stored,groundMax=shape||!groundKnown?10000:stored;
    return S.pointOutsideOrbit(body,shape?.vertices||[place],groundMin+(range?.min??eye),groundMax+(range?.max??eye),
     {latitude:part.latitude??target.latitude,longitude:part.longitude??target.longitude,m:part.m});
   }
   // Entire outlines depend on the view. The registered point can share the
   // same silhouette/cap with the normal solver. For line/area and height
   // ranges a single outline is insufficient to rule out the whole region.
   if(shape||range||!groundKnown)return false;
   const obs=aimObserverAt(aimSavedFrom({...place,stand:'ground',standAglM:eye,groundManualM:stored}),stored);
   const geometry=AstroNotesAlign.geometryFrom(obs,target,{eyeM:obs.eyeM,partId:opts.partId});
   if(!geometry||!Number.isFinite(geometry.angle)||geometry.distanceKm>200||
    Math.abs(S.directionDeclination(obs.latitude,geometry.azimuth,geometry.angle))<=limit)return false;
   if(aimIsMountain(target)){
    let cap=null;
    if(target.id==='fuji')try{cap=await aimIndexedCap(obs,obs.elevation+obs.eyeM,target);}catch{/* Full ridge source below. */}
    if(!cap){
     const ridge=await aimLookRidge(obs,obs.elevation+obs.eyeM,target,{exactSearch:target.id==='fuji'});
     cap=aimSummitCap(ridge,obs,obs.elevation+obs.eyeM,target);
     if(!cap)return false;
    }
    if(!Number.isFinite(cap.base)||!Array.isArray(cap.ridge)||!cap.ridge.length)return false;
    const outline=cap.ridge.concat([[cap.ridge[0][0],cap.base],[cap.ridge.at(-1)[0],cap.base]]);
    return S.outlineOutsideOrbit(body,obs.latitude,geometry.azimuth,outline);
   }
   await AstroNotesAssets.ensureModels();
   const outline=recordSilhouette(obs,target,{eyeM:obs.eyeM});
   return !!outline&&S.outlineOutsideOrbit(body,obs.latitude,geometry.azimuth,outline.polygon);
  };
  const pending=check().catch(()=>{
   if(opportunityReachMemo.get(signature)===pending)opportunityReachMemo.delete(signature);
   return false;
  });
  return pending;
 }
 ,256);
}

async function opportunityFilterOrbit(pairs,live){
 const remaining=[],excluded=[];
 for(const pair of pairs){
  if(!live())return null;
  (await opportunityOutsideOrbit(pair)?excluded:remaining).push(pair);
 }
 return live()?{remaining,excluded}:null;
}

function opportunityPairs(bodies){
 const {groups,shapes}=recordSearchIndex(),pairs=[],unavailable=[];
 for(const favorite of favorites){
  const targets=groups.get(favorite.id);if(!targets)continue;
  // 2026-11-09 線・範囲の地点は範囲内の立ち位置で確かめる（ユーザー「範囲とか線の時も出るようにできないの？」）。
  // 立ち位置ごとの地面・稜線・外形は一度作って同期し、日ごとには太陽・月の通り道の近くだけを確かめる。
  const shape=recordSearchShape(favorite,shapes),saved=shape?{...favorite,shape}:favorite;
  for(const [targetKey,source] of targets){
   const group=source.slice().sort((a,b)=>Number(!!b.registration)-Number(!!a.registration)||when(b)-when(a)||b.updatedAt-a.updatedAt);
   const best=statusOf(favorite.id,targetKey,source);if(!best||best.result==='hidden')continue;
   const target=resolveTarget(targetKey),seen=new Set(),heightRange=RecordHeight.range(favorite.eyeHeightRangeAGL);if(favorite.eyeHeightRangeAGL!=null&&!heightRange){unavailable.push({placeId:favorite.id,targetKey,reason:'height'});continue;
   }if(target&&!recordMatchOpts(target,favorite)){unavailable.push({placeId:favorite.id,targetKey,reason:'alignment'});continue;}
   const savedTarget=best.target,targetMoved=target&&finite(savedTarget.latitude)&&finite(savedTarget.longitude)&&AstroNotesTerrain.distanceKm(savedTarget.latitude,savedTarget.longitude,target.latitude,target.longitude)>=NEAR_KM;
   if(!planningPairs([best],bodies).length){unavailable.push({placeId:favorite.id,targetKey,reason:'access'});continue;}if(!target||targetMoved){unavailable.push({placeId:favorite.id,targetKey,reason:'target'});continue;}
   for(const record of heightRange?[best]:group){
    if(record.removed||record.result==='hidden')continue;
    const o=heightRange||shape?favorite:record.observer||favorite;if(!shape&&AstroNotesTerrain.distanceKm(o.latitude,o.longitude,favorite.latitude,favorite.longitude)>=NEAR_KM){continue;
    }const place={...saved,latitude:o.latitude,longitude:o.longitude,elevation:o.elevation??favorite.elevation,groundManualM:o.elevation??favorite.groundManualM??favorite.elevation,eyeHeightAGL:o.eyeHeightAGL??favorite.eyeHeightAGL??1.5};
    place.standAglM=place.eyeHeightAGL;place.stand='ground';
    const observerKey=JSON.stringify([place.latitude,place.longitude,place.groundManualM,place.eyeHeightAGL,place.shape,heightRange]);
    if(seen.has(observerKey))continue;seen.add(observerKey);
    for(const {body}of planningPairs([record],bodies)){
     const opts=recordMatchOpts(target,favorite,body);if(!opts)continue;const id=JSON.stringify([favorite.id,targetKey,observerKey,body,opts]);pairs.push({id,sourcePlaceId:favorite.id,place,record,target,body,...opts});
    }
   }
  }
 }
 return {pairs,unavailable};
}
function opportunitySignature(){const {records,shapes}=recordSearchIndex();return JSON.stringify([auth?.loginId,accessState.generation,version,favorites,records,shapes,aimTargetList(),opportunityAirKey(),auth?.tools]);}
function opportunityPairSet(signature,bodies){
 if(opportunityPairMemo?.signature!==signature)opportunityPairMemo={signature,sets:new Map()};
 return recordBounded(opportunityPairMemo.sets,JSON.stringify(bodies),()=>opportunityPairs(bodies),4);
}
function opportunityRemember(job){
 if(!job?.scan||job.signature!==opportunitySignature())return;
 const {state}=job.scan;
 const air=job.verify?{key:job.verifyAir,verify:new Map(job.verify),airRows:job.airRows.slice(),probed:new Set(job.probed),probeFailures:new Set(job.probeFailures)}:null;
 opportunityCache.set(job.key,job.remote?{remote:true,through:state.through,air}:{state:{...state,rows:state.rows.slice(),pending:state.pending.slice(),failures:state.failures.slice()},air});
 while(opportunityCache.size>4)opportunityCache.delete(opportunityCache.keys().next().value);
}
function opportunityCancel(clear=false){if(clear)opportunityClosePicker();if(!clear)opportunityRemember(opportunityJob);opportunityJob?.scan?.cancel?.();opportunityJob?.controller?.abort();opportunityEpoch.cancel();opportunityJob=null;if(clear){opportunityPairMemo=null;opportunityCache.clear();
opportunityHost?.replaceChildren();opportunityDom=null;opportunityReturn=null;opportunityRestore=null;opportunityNotice='';}}
function opportunityCurrent(job){return opportunityActive()&&opportunityJob===job&&opportunityEpoch.current(job.epoch)&&job.owner===auth?.token&&job.loginId===auth?.loginId&&job.generation===accessState.generation&&opportunityInputEpoch.current(job.inputEpoch)&&job.revision===version&&
job.air===opportunityAirKey(job.remote);
}
function opportunityNode(tag,attrs={},text=''){const n=document.createElement(tag);Object.assign(n,attrs);n.textContent=text;return n;}
function opportunityClosePicker(){const picker=opportunityPicker;if(!picker)return;opportunityPicker=null;if(picker.dialog.open)picker.dialog.close();picker.dialog.remove();picker.trigger.setAttribute('aria-expanded','false');
if(picker.trigger.isConnected&&opportunityActive())picker.trigger.focus({preventScroll:true});}
function opportunityPickerOptions(kind){return kind==='bodies'?AstroNotesBodies.definitions.filter(b=>opportunityPermittedBodies.includes(b.id)).map(b=>[b.id,b.name]):kind==='places'?opportunityPlaces:opportunityTargets;}
