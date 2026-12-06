// 2026-11-26 trial（段階③）: 探すの入口が、その天体・対象で確かめられる記録の組があるかを先に知るため。
let opportunityCoverMemo={key:'',value:false};
function opportunityCovers(targetId,body){if(!auth?.token||!opportunityAllowed())return false;const key=JSON.stringify([auth.loginId,accessState.generation,version,auth.tools,targetId,body,aimTargetList().map(t=>[t.id,t.latitude,t.longitude])]);
 if(opportunityCoverMemo.key!==key)opportunityCoverMemo={key,value:opportunityPairSet(opportunitySignature(),[body]).pairs.some(p=>p.target?.id===targetId)};return opportunityCoverMemo.value;}
const opportunities={render:renderOpportunities,open:openOpportunityList,covers:opportunityCovers,beginBack:beginOpportunityBack,hasReturn:opportunityHasReturn,returnFromPreview:opportunityReturnFromPreview};

renderRecordsHub();

function discoveryPoints(){
 if(!auth?.token||!toolAllowed('records'))return [];
 const {groups,shapes}=recordSearchIndex(),out=[],seen=new Map();
 for(const f of favorites){
  const shape=recordSearchShape(f,shapes),saved=shape?{...f,shape}:f;
  const live=[...(groups.get(f.id)?.values()||[])].flatMap(source=>{const group=source.slice().sort((a,b)=>Number(!!b.registration)-Number(!!a.registration)||when(b)-when(a)||b.updatedAt-a.updatedAt);return group[0]?.removed?[]:group.filter(r=>!r.removed);});
  for(const r of (f.eyeHeightRangeAGL!=null?live.slice(0,1):live)){
   const o=f.eyeHeightRangeAGL!=null?f:r.observer||f,p={...saved,latitude:o.latitude,longitude:o.longitude,elevation:o.elevation??f.elevation,groundManualM:o.elevation??f.groundManualM??f.elevation,eyeHeightAGL:o.eyeHeightAGL??f.eyeHeightAGL};
   // Keep the actual recorded eye height, even if the current picker uses another floor.
   if(Number.isFinite(o.eyeHeightAGL)){p.standAglM=o.eyeHeightAGL;p.stand='ground';}
   const key=p.shape?JSON.stringify([f.id,p.eyeHeightAGL,p.eyeHeightRangeAGL,p.shape]):JSON.stringify([p.latitude,p.longitude,p.groundManualM,p.eyeHeightAGL,p.eyeHeightRangeAGL]);if(seen.has(key)){seen.get(key).place.discoveryRecordIds.push(r.id);continue;}p.discoveryKey=key;
   p.discoveryRecordIds=[r.id];const entry={place:p,record:r};seen.set(key,entry);out.push(entry);
  }
  if(shape&&!live.length){const p={...saved},key=JSON.stringify([p.latitude,p.longitude,p.elevation,p.eyeHeightAGL,p.shape]);if(!seen.has(key)){p.discoveryKey=key;p.discoveryRecordIds=[];const entry={place:p,record:{result:'seen'}};seen.set(key,entry);out.push(entry);}}
 }
 return out;
}
function registeredRecordPlaces(records,getShape){
 const ids=new Set(records.map(r=>r.placeId));
 return favorites.filter(f=>f.recordRegistered||ids.has(f.id)||getShape(f));
}
function mapPickerPlaces(){
 if(!auth?.token||!toolAllowed('records'))return [];
 const {records,shapes}=recordSearchIndex();
 return registeredRecordPlaces(records,f=>recordSearchShape(f,shapes)).filter(AstroNotesShooting.point);
}
function discoveryRevision(){return version;}
// The saved shooting places, as positions and standing heights only: 探す（新しい撮影地点）leaves out the places that are
// already here (candidate-picker.js inRecords, 2026-11-14).
function savedPlaces(){
 if(!auth?.token||!toolAllowed('records'))return [];
 const {groups,shapes}=recordSearchIndex();
 return favorites.filter(f=>{
  if(!Number.isFinite(f.latitude)||!Number.isFinite(f.longitude))return false;
  // A target registered as a building may also be an observation point. Only
  // skip new places near this address when it is actually saved for shooting.
  return !Number.isFinite(f.targetHeightM)||f.recordRegistered||groups.has(f.id)||!!recordSearchShape(f,shapes);
 }).map(f=>({latitude:f.latitude,longitude:f.longitude,elevation:f.elevation,groundManualM:f.groundManualM,eyeHeightAGL:f.eyeHeightAGL}));
}
async function discoverySearch(plan,points,isCurrent,terrainCache,onProgress){
 if(!terrainCache){const value=await recordEngineDiscover(plan,points,isCurrent,onProgress);if(value)return value;}
 return recordSearch(plan,points,{isCurrent,terrainCache,onProgress});
}

window.MyPlacesUI = { discoveryPoints,discoverySearch,discoveryRevision,savedPlaces,mapPickerPlaces,alignmentText:RecordAlignment.text,
  recordSortControl,sortRecordPlaces, eyeAdjustmentFor, opportunities,recordProgress:showRecordProgress, backupState:()=>({observations:load(),shapes:shapeData()}),imported:()=>{notebookNotice='';version++;candidateCache.clear();changed();
},selectShape, resetShapePicker, shapeFor, withShape, drawShape, renderAim, renderPickerPanel, skyDraw, skyRender, skyPreview, skyOverlap:s=>{if(s===skySession&&skyOwner===auth?.token)checkOverlap(s);}, leaveSky, pickSky, badge, openPlace, recordFor, quickRecord, load, renderRecordsHub };
// 読み込みより先に構図が描かれていたら、ここで一覧を出す
if (el('aimView') && !el('aimView').hidden) { try { renderAim(); } catch { /* 構図を止めない */ } }
// A map without an observer renders synchronously, before this deferred module arrives.
if (el('skyMapView') && !el('skyMapView').hidden) SkyMapUI?.render?.();
})();

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotesAlign!=='undefined')globalThis.SoramiAlign=AstroNotesAlign;if(typeof AstroNotesAssets!=='undefined')globalThis.SoramiAssets=AstroNotesAssets;if(typeof AstroNotesAtmosphere!=='undefined')globalThis.SoramiAtmosphere=AstroNotesAtmosphere;
if(typeof AstroNotesBodies!=='undefined')globalThis.SoramiBodies=AstroNotesBodies;if(typeof AstroNotesLibrary!=='undefined')globalThis.SoramiLibrary=AstroNotesLibrary;if(typeof AstroNotesShooting!=='undefined')globalThis.SoramiShooting=AstroNotesShooting;
if(typeof AstroNotesTerrain!=='undefined')globalThis.SoramiTerrain=AstroNotesTerrain;
