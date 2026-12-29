// Trial adapter. Existing session owns selection; discovery owns search jobs.
(()=>{
'use strict';
let run=0,section=null,condition='',watch=null,controller=null,homeCondition='';
const mainWorkspace=()=>globalThis.TrialExplore?.candidateWorkspace?.();
const dateSelection=()=>{const s=SkyMapUI.selectionState();return Number.isFinite(s?.at)?s:SkyMapUI.workspaceHost()?.session;};
const contextActive=()=>{const main=mainWorkspace();return main?main.active():document.getElementById('placeSheet')?.open&&typeof placeSheetFor!=='undefined'&&placeSheetFor==='skymap'&&!document.getElementById('recentCandidates')?.hidden;};
let dateNavigation=null,dateCalendar=null,autoSearchTimer=null,dateRefreshPending=false,hasSearched=false,returnSearch=null,returnedSearchFrame=null;
let timeChoice='day',windowStart='00:00',windowEnd='23:59',includeRoads=false,distanceChoice=null;
// The condition whose search is running: a change of conditions stops it, and the new section says so.
let runningSearch=null;
// 2026-12-27 ユーザー「こんなに近場ばっかりいらない」「こういうの狙ってんだよ」（約26km先の塔の先端に大きな月が重なる写真）:
// 既定は離れた場所だけを探す（下限は対象の高さから recommend.js farMinM）。
// 「近場でゲイン等の真上に載せるとかもする可能性はある」ので、近くだけを探す選択も置く（混ぜると10か所の枠で近場まで届かない）。
const distanceChoices=[['far','遠くから'],['near','近くから見上げる'],['0','指定なし'],...[3,5,8,15].map(km=>[String(km*1000),km+'km以上'])];
// null は未操作。図で重ねる位置を決めた検索（近くから先端の真上に載せるなど）では、既定で距離を絞らない。
const distanceNow=composed=>distanceChoice??(composed?'0':'far');
function distanceRange(target,composed=false){
 const choice=distanceNow(composed),auto=['far','near'].includes(choice),m=auto?globalThis.AstroNotesCandidateRecommend.farMinM(target,typeof aimIsMountain==='function'&&aimIsMountain(target)):Number(choice);
 if(!m)return {};
 // 既定の「遠くから」は探索だけに効かせ、保存してある撮影地点は隠さない。
 return {...(choice==='near'?{maxDistanceM:m}:{minDistanceM:m}),distanceChosen:choice!=='far'};
}
const dataTag=new URL(document.currentScript.src,location.href).searchParams.get('v')||'0';
const dataHashes=/* BUILD_DATA_HASHES */{};
// The trial keeps no copy of this data: its page points at the production folder (build-preview.py).
const dataBase=document.querySelector('meta[name="astronotes-data-base"]')?.content||'data/';
async function readData(name,{signal,expectedHash=dataHashes[name],version=dataTag,priority}={}){
 const r=await fetch(dataBase+name+'?v='+version,{signal,priority});
 if(!r.ok)throw Error('data');
 const bytes=await r.arrayBuffer(),hash=await globalThis.AstroNotes.Digest.sha256Hex(bytes);
 if(hash!==expectedHash)throw Error('data-version');
 return JSON.parse(new TextDecoder().decode(bytes));
}
const cachedData=new Map();
function loaded(name,options={}){
 if(!cachedData.has(name)){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),10000);
  cachedData.set(name,readData(name,{...options,signal:ctrl.signal}).catch(e=>{cachedData.delete(name);throw e;}).finally(()=>clearTimeout(timer)));
 }
 return cachedData.get(name);
}
// Saved targets standing on a PLATEAU building take its shape on this page (見え方 and new places).
const osmNamesHash=document.querySelector('meta[name="astronotes-osm-building-names"]')?.content;
const plateauShapes=globalThis.AstroNotesPlateauBuildings?.create({
 load:loaded,base:dataBase+'building-shapes/',
 loadNames:osmNamesHash?()=>loaded('building-shapes/osm-names.json',{expectedHash:osmNamesHash,version:osmNamesHash}):null
})||null;globalThis.AstroNotesPlateauShapes=plateauShapes;
// The targets the app lists carry their PLATEAU shape, so the overlap list and registered places (calculation
// workers) use it too; it is part of a pair's geometry key, so geometry made with the estimate is not reused.
if(typeof globalThis.aimTargetList==='function'&&!globalThis.aimTargetList.plateauShapes){
 const listed=globalThis.aimTargetList,withShape=function(){return listed.apply(this,arguments).map(t=>{const m=String(t?.id||'').startsWith('fav:')&&globalThis.AstroNotesCityModels?.[t.id];return m&&String(m.id).startsWith('plateau-')?{...t,cityModel:m}:t;});};
 withShape.plateauShapes=true;globalThis.aimTargetList=withShape;
}
async function refreshShapes(){
 if(!plateauShapes||typeof aimTargetList!=='function')return;
 try{const changed=await plateauShapes.prepare(aimTargetList());if(!changed.length)return;if(changed.includes(SkyMapUI?.selectionState?.()?.target?.id))SkyMapUI.render?.();document.dispatchEvent(new Event('astronotes-records-change'));
 }catch{/* Shapes are an enhancement; the outline estimate stays. */}
}
document.addEventListener('astronotes-records-change',refreshShapes);
let againForRecords=null;document.addEventListener('astronotes-records-change',()=>againForRecords?.());
(globalThis.startupSessionReady||Promise.resolve()).then(refreshShapes,()=>{});
let availableLabels=null;
// 読めたものは残し、欠けたファイルだけを次の機会に取り直す。
const labelFiles=async names=>{
 const wanted=Object.entries(names).filter(([key])=>!availableLabels?.[key]),values=await Promise.all(wanted.map(([,name])=>loaded(name).catch(()=>null)));
 return availableLabels={...availableLabels,...Object.fromEntries(wanted.map(([key],i)=>[key,values[i]]))};
};
const loadLabels=()=>labelFiles({addresses:'candidate-label-addresses.json',facilities:'candidate-label-facilities.json'});
// 探すの一覧だけが使う、施設の利用時間・祝日・駅。祝日表は都庁の休室日を確かめた時のもの（data/aim-viewpoints.json）1つだけ。
const adviceMissing=()=>!availableLabels?.hours||!availableLabels.stations||!availableLabels.calendar;
const loadAdvice=async()=>{
 await labelFiles({hours:'candidate-facility-hours.json',stations:'candidate-stations.json',viewpoints:'candidate-viewpoints.json'});
 availableLabels.calendar=availableLabels.viewpoints?.places?.find(p=>p.access?.holidayCalendar)?.access.holidayCalendar||null;return availableLabels;
};
const knownTownAddresses=new Map(),townKey=({latitude,longitude})=>latitude+','+longitude;
function setTownAddress(row,{address,year}){
 row.place.subtitle=address.names[0];row.place.name=AstroNotesCandidateLabels.townTitle(row.place.name,address.names[0]);row.labels.address=address;row.labels.addressYear=address.sourceIds.includes('gsi-reverse-geocoder')?null:year;
}
async function fillTownAddresses(rows,isCurrent){
 const unresolved=rows.filter(row=>['outside-coverage','no-area-match','unavailable'].includes(row.labels.address.status));
 if(!unresolved.length)return false;
 const index=await loaded('candidate-towns/index.json',{priority:'low'}).catch(()=>null);
 if(!isCurrent())return false;
 const matches=await Promise.all(unresolved.map(async row=>{
  const files=AstroNotesCandidateLabels.townFiles(index,row.place);
  const layers=await Promise.all(files.map(ward=>loaded('candidate-towns/'+ward.file,{expectedHash:ward.sha256,priority:'low'}).catch(()=>null)));
  const address=AstroNotesCandidateLabels.townAddress(layers,row.place);
  if(address||!AstroNotesCandidateLabels.isGenericName(row.place.name)||!isCurrent())return {row,address};
  // The bundled towns cover the 23 wards. A nameless place outside them asks the GSI address service the app already uses.
  const name=await reverseGsiAddress(row.place.latitude,row.place.longitude).catch(()=>'');
  return {row,address:name?{status:'matched',names:[name],sourceIds:['gsi-reverse-geocoder']}:null};
 }));
 if(!isCurrent())return false;
 let changed=false;
 for(const {row,address} of matches)if(address){
  const value={address,year:index?.year};
  knownTownAddresses.set(townKey(row.place),value);
  if(knownTownAddresses.size>1024)knownTownAddresses.delete(knownTownAddresses.keys().next().value);
  setTownAddress(row,value);changed=true;
 }
 return changed;
}
const filterKey=p=>JSON.stringify([p.owner,p.body,p.target,p.partId,p.limb,p.matchMode,p.includeRoads===true]);
// Shared, bounded tile cache for recorded rows. Road edges classify a location;
// they never make it a new candidate or change its visibility evidence.
const recordedPlaceContext=AstroNotesCandidateLabels.createRoadContext({fetchImpl:fetch.bind(globalThis),decodeAreas:(...args)=>AstroNotesTerrain.decodeWaterLayer(...args),
 loadFacilities:async p=>{try{if(!osmPlaces)throw Error('facility-data-unavailable');return AstroNotesCandidateDiscovery.createPlaceProvider.parseElements(await osmPlaces.elementsIn([p.longitude,p.latitude,p.longitude,p.latitude]));}
  catch(e){globalThis.AstroNotesErrors?.note('candidates.facilities',e);throw e;}}});
AstroNotesCandidatePicker.configure({loadLabels,labelsSnapshot:()=>availableLabels,createMapView,filterKey,alignmentText:(t,v)=>MyPlacesUI.alignmentText(t,v),bodyName:id=>AstroNotesBodies.definition(id)?.name||id,mapIcon:UI_ICONS.map,
 angleIcons:{up:UI_ICONS.angleUp,down:UI_ICONS.angleDown,level:UI_ICONS.angleLevel},
 towards:(from,to)=>{const g=AstroNotesTerrain.inverse(from.latitude,from.longitude,to.latitude,to.longitude);return {km:g.km,direction:issDir16(g.azimuth)};},
 geometryFrom:(...args)=>AstroNotesAlign.geometryFrom(...args),isMountain:t=>aimIsMountain(t),geometryKey:()=>AstroNotesAtmosphere.targetK(),
 placeContext:recordedPlaceContext,
 getScroller:()=>mainWorkspace()?.scroller(),getReturnScroll:()=>mainWorkspace()?.returnScroll?.(),
 onRendered(count){mainWorkspace()?.restoreScroll(count);globalThis.AstroNotesMapWorkspace?.refreshCandidatePins(true);
  const toggle=document.getElementById('candidateMapToggle'),label=toggle?.querySelector('[data-candidate-map-label]');
  if(!label)return;
  const onMap=document.getElementById('skyMapView').hasAttribute('data-explore-sheet');
  const text=onMap?'ピンに合わせる':toggle.getAttribute('aria-expanded')==='true'?'一覧に戻る':'地図';
  if(label.textContent!==text)label.textContent=text;
  if(onMap){toggle.removeAttribute('aria-expanded');toggle.setAttribute('aria-controls','skyMapCanvas');}
  else if(toggle.getAttribute('aria-controls')==='skyMapCanvas'){toggle.removeAttribute('aria-controls');toggle.setAttribute('aria-expanded','false');}
 },requestKey:p=>AstroNotesCandidateDiscovery.requestKey(p)+(p.distanceChosen?'|distance':'')});
// Water and building decoders read different layers of the same GSI vector tile.
// Reuse the successful bytes across those reads, without merging their evidence
// or retaining failed requests. Bound this small buffer separately from decoded tile caches.
function candidateVectorReader(fetchData,{maxBytes=8*1024*1024,maxTiles=64}={}){
 const tiles=new Map();let bytes=0;
 const forget=url=>{const item=tiles.get(url);if(item){bytes-=item.body?.byteLength||0;tiles.delete(url);}};
 return async (url,options)=>{
  if(typeof url!=='string'||!url.startsWith('https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/16/'))return fetchData(url,options);
  const signal=options?.signal;
  if(signal?.aborted)throw signal.reason??Error('candidate-cancelled');
  const item=tiles.get(url);
  if(item){
   if(Date.now()<item.until){tiles.delete(url);tiles.set(url,item);return new Response(item.body,{status:item.status});}
   forget(url);
  }
  const res=await fetchData(url,options);
  if(res.status!==200&&res.status!==404||/no-store/i.test(res.headers.get('cache-control')||''))return res;
  const body=res.status===200?await res.arrayBuffer():null;
  if(signal?.aborted)throw signal.reason??Error('candidate-cancelled');
  if((body?.byteLength||0)<=maxBytes){
   forget(url);tiles.set(url,{body,status:res.status,until:Date.now()+300000});bytes+=body?.byteLength||0;
   while(bytes>maxBytes||tiles.size>maxTiles)forget(tiles.keys().next().value);
  }
  return new Response(body,{status:res.status});
 };
}
const candidateFetch=candidateVectorReader(fetch.bind(globalThis));
function fetchBuildingTile(url){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 return candidateFetch(url,{mode:'cors',signal:controller.signal}).finally(()=>clearTimeout(timer));
}
// One batch used to have 96 tiles. The search now starts 15 more places early and each warms at most 24 tiles ahead of its
// line: 96 (this batch) + 96 (places started for the next one) + 55 x 24 stays under 1536, so work started early can never
// use up the reads of the place being judged. Measured use is at most about 360 (2026-12-27).
const live=AstroNotesCandidateTerrain.createLive({geo:AstroNotesTerrain,maxDurationMs:120000,lookAhead:true,maxTiles:1536,maxCachedTiles:192});
 // Ground under GSI footprints the height grid lacks: the 10 m DEM (a building's base, not a sight line) on its own
 // tile budget, so it never starves the sight-line terrain. A search step longer than 35 s no longer runs out of time.
 const footprintGround=AstroNotesCandidateTerrain.createLive({geo:AstroNotesTerrain,maxTiles:160,maxDurationMs:120000,layers:[['dem',14]]});
const groundPort={...AstroNotesTerrain,resetBudget:()=>live.resetBudget(),groundElevation:async(lat,lon,options={})=>{const r=await live.sample({latitude:lat,longitude:lon},options);return options.withSource?(Number.isFinite(r.height)?{elevation:r.height,source:r.layer}:null):r.height;}};
// Places, woods and bridges from the bundled OSM extract (Overpass only if it cannot be read).
 const osmPlaces=globalThis.AstroNotesOsmPlaces?.create({load:loaded,base:dataBase+'osm-places/'})||null;
 const provider=AstroNotesCandidateDiscovery.createPlaceProvider({terrain:groundPort,fetchImpl:candidateFetch,loadViewpoints:()=>loaded('candidate-viewpoints.json'),loadSurveyed:()=>loaded('candidate-surveyed-viewpoints.json'),places:osmPlaces});
let modelPromise=null,staticPromise=null,viewModelPromise=null;
const staticTerrain=()=>staticPromise||=loaded('candidate-terrain.json').then(d=>d?AstroNotesCandidateTerrain.decode(d):null).catch(()=>null);
// The composition's ground line comes from the search's own sight line to the target (2026-11-13): one calculation
// for the list and the figure. Its own tile budget, so a figure never starves a running search.
const viewLive=AstroNotesCandidateTerrain.createLive({geo:AstroNotesTerrain,maxTiles:300,maxDurationMs:60000});
// Buildings: PLATEAU top heights (every city PLATEAU covers) along each line, GSI footprints elsewhere. One instance, so
// the figure's buildings in front and the search's share their tiles.
let heightsModel=null;
// Trees: the canopy map read where a line needs it, standing on the 10 m DEM. Its own tile budget for the ground.
const treeGround=AstroNotesCandidateTerrain.createLive({geo:AstroNotesTerrain,maxTiles:200,maxDurationMs:120000,layers:[['dem',14]]});
const treeHeights=globalThis.AstroNotesTreeHeights?.create({groundAt:p=>treeGround.sample(p).then(r=>r.height)})||null;
const sharedHeights=()=>heightsModel||=AstroNotesCandidateHeights.create({base:dataBase+'building-heights/',loadIndex:()=>loaded('building-heights/index.json'),ownFootprint:key=>plateauShapes?.footprint(key)||null,ownFootprintVersion:key=>plateauShapes?.attachedTo(key)||null,
 obstacles:osmPlaces?(a,b)=>osmPlaces.obstaclesAlong(a,b):null,gsiAlong:(a,b)=>AstroNotesTerrain.gsiBuildingsAlong(a,b,{fetchImpl:fetchBuildingTile}),groundAt:p=>footprintGround.sample(p).then(r=>r.height)});
// 見える場所の地図 (visibility-map.js). Built-in targets carry a map made beforehand (tools/build-visibility-maps.mjs);
// a saved target's map is made on this device while searching (at most MAP_BUDGET_MS a search, to 20 km) and kept here.
const MAP_BUDGET_MS=20000;
const visibilityStore=(()=>{let db=null;
 const open=()=>db||=new Promise((resolve,reject)=>{if(typeof indexedDB==='undefined'){reject(Error('indexedDB unavailable'));return;}const r=indexedDB.open('astronotes-visibility-map',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('maps');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}).catch(e=>{db=null;throw e;});
 const run=(mode,fn)=>open().then(d=>new Promise((resolve,reject)=>{const tx=d.transaction('maps',mode),req=fn(tx.objectStore('maps'));tx.oncomplete=()=>resolve(req?.result);tx.onerror=()=>reject(tx.error);}));
 return {get:key=>run('readonly',s=>s.get(key)),set:(key,value)=>run('readwrite',s=>s.put(value,key))};})();
const mapGround=AstroNotesCandidateTerrain.createLive({geo:AstroNotesTerrain,maxTiles:3000,maxDurationMs:600000,layers:[['dem',14]]});
const builtInMaps=new Set(Object.keys(dataHashes).filter(n=>n.startsWith('visibility/')).map(n=>n.slice(11,-5)));
const visibilityMap=globalThis.AstroNotesVisibilityMap?.create({ground:mapGround,buildings:sharedHeights(),trees:treeHeights,store:visibilityStore,capM:20000,
 builtIn:target=>builtInMaps.has(target.id)?loaded('visibility/'+target.id+'.json'):null})||null;
const mapEligible=plan=>!!plan?.target&&!(plan.composition||plan.strict||plan.profile==='summit-contact'||plan.target.rim)&&(plan.target.parts||[]).some(p=>Number.isFinite(p.m));
const prefilter=visibilityMap&&{
 async regions(plan,regions,{isCurrent,deadline=Infinity}){
  if(!mapEligible(plan))return null;
  const t=plan.target,options={isCurrent,deadline:Math.min(deadline,Date.now()+MAP_BUDGET_MS)};
  // A complete bundled or saved map needs no bearings derived from this day's regions.
  let m=await visibilityMap.ensure(t,[],options);
  if(!isCurrent()||!m?.levels?.length)return null;
  if(m.sectors.size<360){
   const inv=(lat,lon)=>AstroNotesTerrain.inverse(t.latitude,t.longitude,lat,lon).azimuth;
   const bearings=regions.flatMap(({bbox:[w,s,e,n]})=>[inv((s+n)/2,(w+e)/2),inv(s,w),inv(s,e),inv(n,w),inv(n,e)]);
   m=await visibilityMap.ensure(t,bearings,options);
  }
  if(!isCurrent()||!m?.sectors.size)return null;
  const need=AstroNotesVisibilityMap.needFor(m);
  return {regions:regions.filter(r=>!AstroNotesVisibilityMap.regionHidden(m,t,r.bbox,need)),context:{map:m,need}};
 },
 point(plan,point,{map,need}){const r=AstroNotesVisibilityMap.lookup(map,plan.target,point.latitude,point.longitude);return !(r.known&&r.count<need);}
};
// Share canopy pixels, while the preview and search use independent DEM request budgets.
const viewTreeGround=AstroNotesCandidateTerrain.createLive({geo:AstroNotesTerrain,maxTiles:160,maxDurationMs:60000,layers:[['dem',14]]});
const viewTrees=treeHeights&&{sight:(observer,ray,options)=>treeHeights.sight(observer,ray,{...options,sampleGround:p=>viewTreeGround.sample(p).then(r=>r.height)})};
const viewModel=()=>viewModelPromise||=staticTerrain().then(dem=>AstroNotesCandidateModel.createGeneric({align:AstroNotesAlign,bodies:AstroNotesBodies,geo:AstroNotesTerrain,terrain:viewLive,heights:sharedHeights(),trees:viewTrees,
 staticTerrain:dem}));
const roofViewModel=AstroNotesCandidateModel.createGeneric({align:AstroNotesAlign,heights:sharedHeights()});
const previewCache=new Map();
const previewKey=(o,t,refractionK)=>[o.latitude,o.longitude,o.elevation,o.eyeM,t.id,t.latitude,t.longitude,plateauShapes?.attachedTo(t.id)?.id??null,refractionK];
function cachedPreview(key,current,read,complete){
 const saved=previewCache.get(key);
 if(saved&&saved.until>Date.now()&&!saved.cancelled){
  saved.readers?.add(current);previewCache.delete(key);previewCache.set(key,saved);
  return saved.promise;
 }
 const entry={until:Infinity,promise:null,readers:new Set([current]),cancelled:false};
 const isCurrent=()=>{
  if(!entry.readers)return false;
  for(const reader of entry.readers)if(!reader())entry.readers.delete(reader);
  if(entry.readers.size)return true;
  entry.cancelled=true;return false;
 };
 entry.promise=Promise.resolve().then(()=>read(isCurrent)).then(value=>{
  if(!complete(value))entry.until=Date.now()+12000;
  return value;
 }).catch(error=>{if(previewCache.get(key)===entry)previewCache.delete(key);throw error;})
 .finally(()=>{entry.readers=null;});
 previewCache.set(key,entry);
 while(previewCache.size>12)previewCache.delete(previewCache.keys().next().value);
 return entry.promise;
}
const stillHere=()=>true;
AstroNotesCandidatePicker.movementSurface=async(seed,current=stillHere,{refresh=false}={})=>{
 const shape=AstroNotesShooting.cleanShape(seed.shape||globalThis.MyPlacesUI?.withShape?.(seed)?.shape);
 if(shape){const vertices=shape.vertices.map(p=>[p.longitude,p.latitude]),ring=[...vertices,vertices[0]];
  return {origin:{latitude:seed.latitude,longitude:seed.longitude},radiusM:600,label:seed.name||'記録の撮影範囲',kind:'recorded',sourceIds:[],boundary:shape.type==='area'?[[ring]]:[],
   geometry:shape.type==='area'?{polygons:[[ring]],lines:[]}:{polygons:[],lines:[vertices]}};
 }
 if(seed.nonTerrainStructure)return null;
 return provider.nearby(seed,{isCurrent:current,refresh});
};
AstroNotesCandidatePicker.movementPoint=AstroNotesCandidateDiscovery.createPlaceProvider.movementPoint;
AstroNotesCandidatePicker.movementGuides=(plan,domain,options)=>AstroNotesCandidateComposition.localGuides(plan,domain,{...options,align:AstroNotesAlign,bodies:AstroNotesBodies,yieldTask:AstroNotesLibrary.pause});
AstroNotesCandidatePicker.hiddenView=(observer,target,partId,current=stillHere)=>{
 const refractionK=AstroNotesAtmosphere.targetK();
 return cachedPreview(JSON.stringify(['center',...previewKey(observer,target,refractionK),target.groundM,target.parts,partId]),current,async isCurrent=>{
  const model=await viewModel();
  if(!isCurrent())throw Error('candidate-cancelled');
  viewLive.resetBudget();viewTreeGround.resetBudget();
  return model.hiddenView(observer,target,{partId,isCurrent,refractionK});
 },value=>value?.complete);
};
AstroNotesCandidatePicker.skylineView=(observer,target,azimuths,current=stillHere)=>{
 const refractionK=AstroNotesAtmosphere.targetK();
 return cachedPreview(JSON.stringify(['roof',...previewKey(observer,target,refractionK),azimuths]),current,isCurrent=>
  roofViewModel.skylineView(observer,target,azimuths,{isCurrent,refractionK}),rows=>rows?.every(row=>row.complete));
};
function loadModel(){
 // These independent assets are shared with later points and search actions.
 if(!modelPromise)modelPromise=Promise.all([
  AstroNotesAssets.ensureModels(),
  staticTerrain(),
  loaded('candidate-sidewalks.json').catch(()=>null)
 ]).then(([,dem,sidewalks])=>AstroNotesCandidateModel.createGeneric({
  align:AstroNotesAlign,bodies:AstroNotesBodies,geo:AstroNotesTerrain,terrain:live,
  heights:sharedHeights(),trees:treeHeights,staticTerrain:dem,sidewalks,angularPrefilter:true
 })).catch(error=>{modelPromise=null;throw error;});
 return modelPromise;
}
let evaluationBudgetStarted=false,advicePromise=null;
// 調査済みの地点を判定する前に1回だけ待つ。読めなければ「要確認」のまま続ける。
const facilityClosedAt=row=>globalThis.AstroNotesCandidateRecommend.facilityOf(row,availableLabels||{}).opening?.state==='closed';
const adviceOnce=()=>advicePromise||=loadAdvice().finally(()=>{advicePromise=null;});
const acceptCandidate=(plan,row)=>{
 // その時刻に入れない施設は、見つけた数に入れない（先に見つかった10か所の枠を使わせない）。
 if(facilityClosedAt(row))return 'facilityClosed';
 if(!plan.pointNight)return true;const o=row.assumedObserver||row.place;if(!o)return false;
 return AstroNotesShooting.nightAllowed(plan.body,row.event?.at,{...o,elevation:(o.elevation??0)+(o.eyeM??o.eyeHeightAGL??1.5)},AstroNotesBodies);
};
const engine=AstroNotesCandidateDiscovery.createGenericSearch({provider,bodies:AstroNotesBodies,prefilter,reachM:AstroNotesCandidateModel.towerQuality.reachM,lookAhead:16,enoughPoints:6,maxPointsPerBatch:160,acceptCandidate,
 evaluate:async(p,point,data,options)=>{const [model]=await Promise.all([loadModel(),point.surveyedTargets&&adviceMissing()?adviceOnce():null]);
if(plateauShapes&&String(p.target?.id||'').startsWith('fav:')&&!plateauShapes.attachedTo(p.target.id))await plateauShapes.prepare([p.target]).catch(()=>{});if(!options.isCurrent())throw Error('candidate-cancelled');
if(!evaluationBudgetStarted){live.resetBudget();footprintGround.resetBudget();treeGround.resetBudget();
evaluationBudgetStarted=true;}
// A surveyed place lies off the day's line and reads ground no other place of the batch reads (an observation room's rays
// run far over the land): the 96 tiles of a batch ran out on the surveyed places and left them and the places after them
// unconfirmed (2026-11-15). Each adds a batch's worth before and after it. It only adds: places are read at the same time,
// and a fresh budget would forget what the others have used (2026-12-27).
if(point.surveyedTargets){live.allow();try{return await model.evaluate(p,point,data,options);}finally{if(options.isCurrent())live.allow();}}
return model.evaluate(p,point,data,options);}});
// 前もって作った場所カード（prepared-answers.js）。条件が同じなら、探した結果としてそのまま一覧に出す。「候補を探し直す」はいつもここで探す。
const preparedAnswers=AstroNotesPreparedAnswers.create({load:loaded,base:dataBase+'candidate-places/',rules:/* BUILD_SEARCH_RULES */'',
 open:file=>AstroNotesPlaceCards.create(file,{bodies:AstroNotesBodies,align:AstroNotesAlign,photographability:AstroNotesCandidateModel.photographability})});
async function recall(plan,isCurrent,signal){
 try{
  // 営業時間が分からないまま施設を候補にしない。カードと同時に読み、読めなければ今までどおり探す。
  const saved=await preparedAnswers.find(key(plan),signal,row=>acceptCandidate(plan,row),async()=>{if(adviceMissing())await adviceOnce();if(adviceMissing())throw Error('place-cards-advice');});if(!saved||!isCurrent())return false;
  return !!engine.prime(plan,saved);
 }
 catch(e){globalThis.AstroNotesErrors?.note('candidates.prepared',e);return false;}
}
const stop=()=>{if(autoSearchTimer!==null)clearTimeout(autoSearchTimer);autoSearchTimer=null;if(watch!==null)clearInterval(watch);watch=null;controller?.abort();controller=null;};
// The refraction settings only: weather the view loads later for a chosen place (気象予報) must not discard the places
// already found when going back to the list (2026-11-11, seen on the iPhone). The evaluator keys its own caches by the data.
const air=()=>JSON.stringify([typeof aimAirSettings==='undefined'?'standard':aimAirSettings]);
const context=s=>AstroNotesCandidatePicker.contextKey(s);
function missingSearchTime() {
 if (timeChoice !== 'window') return null;
 if (!windowStart) return 'candidateSearchStart';
 return windowEnd ? null : 'candidateSearchEnd';
}
AstroNotesCandidatePicker.searchTiming = at => ({timeSpec: timeSpec(at), missingField: missingSearchTime()});
function timeSpec(at){
 if(timeChoice==='instant')return {kind:'instant',at};
 if(timeChoice==='window'){const start=AstroNotesCandidateDiscovery.day(at),ms=x=>{const [h,m]=x.split(':').map(Number);return (h*60+m)*60000;},a=ms(windowStart),b=ms(windowEnd);return {kind:'window',start:start+a,end:start+b+(b<a?86400000:0)};}
 return {kind:'day',at:AstroNotesCandidateDiscovery.day(at),timezone:'Asia/Tokyo'};
}
// Returning from an overnight candidate keeps the search on the original day.
function overnightSearchFor(s){
 return returnSearch&&s.candidateOpportunity?.id===returnSearch.rowId&&s.at===returnSearch.viewAt?returnSearch:null;
}
AstroNotesCandidatePicker.mapPinTimeKey=s=>{
 if(timeChoice==='day')return 'day';
 const timing=overnightSearchFor(s)?.plan.timeSpec??timeSpec(s.at);
 return timing.kind==='instant'?'instant:'+timing.at:'window:'+timing.start+':'+timing.end;
};
// The map band is an explicit restriction for this target and celestial body.
const mapBandScope=s=>s?.target&&globalThis.AstroNotesMapWorkspace?.centerMode()==='target'
 ?JSON.stringify([auth?.loginId,s.body,s.target.id,s.target.latitude,s.target.longitude,s.partId]):null;
let onlyMapBand=null;
function snapshot(){
 if(typeof SkyMapUI==='undefined'||typeof auth==='undefined'||!auth||typeof screenAllowed!=='function'||!screenAllowed('skymap')||!screenAllowed('framing'))return null;
 const s=SkyMapUI.selectionState(),bandScope=mapBandScope(s);
 if(onlyMapBand!==bandScope)onlyMapBand=null;
 if(!s?.target||!Number.isFinite(s.at))return null;
 const host=document.querySelector('#exploreScenePanel #aimLook'),view=host?._trialCompositionView;
 // The preview fills the same map-owned content width (max 780px); derive its dimensions without revealing or painting it.
 const W=mainWorkspace()?.previewWidth(),H=W?(host?._full&&host._fullH?Math.round(host._fullH):Math.round(Math.min(W>=640?620:440,W*(aimIsMountain(s.target)?.66:.9)))):null;
 const lens=typeof aimLens==='undefined'?null:{mode:aimLens.on&&aimLens.mode==='manual'?'evaluate':'unspecified',focal:aimLens.focal,sensorWidth:AIM_SENSOR[aimLens.sensor]?.[0],sensorHeight:AIM_SENSOR[aimLens.sensor]?.[1],portrait:aimLens.portrait,crop:1,viewModel:'scene',
 aspect:W&&H?W/H:view?.W&&view?.H?view.W/view.H:1,pan:[...(host?._lensOffset||[0,0])],targetExtent:s.partId==='__whole'?'overlap':'anchor'};
 const extraTargets=typeof aimSceneExtraTargets==='function'?aimSceneExtraTargets(s.target.id):[];
 // With one target overlapped as a whole, only the body and what it overlaps have to fit (2026-11-11 ユーザー「天体と重なる所
 // だけ確認」): no lens drops a place then, so the lens stays out of the search. Choosing a place sets the focal length and the
 // frame for its view; leaving the lens in the key would drop the found places on the way back.
 // The same holds for a mountain: the body overlaps the summit itself, so the two are always in one frame.
 const composed=globalThis.AstroNotesTrialComposition?.plan(s)||{},onSummit=s.matchMode==='overlap'&&!s.partId&&!composed.composition&&aimIsMountain(s.target);
 const searchLens=(s.partId==='__whole'||onSummit)&&!extraTargets.length?{mode:'unspecified'}:lens;
 const seedBand=onlyMapBand?globalThis.AstroNotesMapWorkspace?.searchBand?.(s):null;
 const selected={...s,authGeneration:mainWorkspace()?.epoch(),owner:auth.loginId,expected:context(s),atmosphere:air(),lens:searchLens,extraTargets,timeSpec:timeSpec(s.at),pointNight:!AstroNotesBodies.definition(s.body)?.limbs,profile:typeof aimIsMountain==='function'&&aimIsMountain(s.target)?'summit-contact':'building-near',
  ...composed,...(globalThis.AstroNotesTrialOverlap?.searchPlan?.(s)||{}),includeRoads,
  ...distanceRange(s.target,!!composed.composition),
  // 地図の帯を指定した場合は、その範囲に探索の種を絞る。
  ...(seedBand?{seedBand}:{})};
 // A next-day event in an overnight window does not change the search day.
 const previous=overnightSearchFor(s);
 const overnight=previous?{...selected,at:previous.plan.at,timeSpec:previous.plan.timeSpec}:null;
 // The preview can change the focal length and pan to frame a candidate.
 // On return, keep those preview values out of the original search's identity.
 if(returnedSearchFrame&&mainWorkspace()?.active()){
  for(const plan of overnight?[overnight,selected]:[selected]){
   const originalFrame={...plan,lens:returnedSearchFrame.lens};
   if(uiKey(originalFrame)===returnedSearchFrame.identity)return originalFrame;
  }
  returnedSearchFrame=null;
 }
 if(overnight&&key(overnight)===previous.key)return overnight;
 return selected;
}
const key=p=>p?AstroNotesCandidateDiscovery.requestKey(p):'';
// distanceChosen: 同じ下限でも、自分で選んだ距離は保存済みの撮影地点にも効く（探した結果は同じなので key には入れない）。
const uiKey=p=>key(p)+'|'+(p?.authGeneration??'')+(p?.distanceChosen?'|distance':'');
AstroNotesCandidatePicker.captureSearchPlan=()=>{const plan=snapshot();return plan&&engine.cached(plan)?plan:null;};
// 2026-11-25 ユーザー「別のAppに飛んで戻ると一覧に移動してる」「条件変わってないのに毎回検索始める」: iPhoneは裏へ回したページを
// 捨てて読み直す。見つけた候補を持ち越し、読み直した後も同じ条件なら探し直さずに出す。
const pendingSourceCount=coverage=>coverage.retryPending??Number(!!coverage.loaded?.some(c=>c.failedRegions?.length||c.missing?.includes('time-budget')));
AstroNotesCandidatePicker.exportSearch=plan=>{
 plan=plan||snapshot();const result=plan&&engine.cached(plan);if(!result)return null;
 // A page repeats the entire region list. Hundreds of such lists exceed
 // the storage quota, while the provider cursor cannot be restored anyway.
 const coverage={...result.coverage,retryPending:pendingSourceCount(result.coverage)};
 delete coverage.loaded;
 return {key:key(plan),distanceChoice,result:{...result,coverage}};
};
AstroNotesCandidatePicker.importSearch=saved=>{
 // The distance limit is part of the key and lives only on this page: put it back first, and keep it only if the result fits.
 // Results saved before 2026-12-27 hold the limit in metres (0: none).
 const before=distanceChoice,kept=saved?.distanceChoice===undefined&&Number.isFinite(saved?.minDistanceM)?String(saved.minDistanceM):saved?.distanceChoice;
 if(kept===null||distanceChoices.some(([value])=>value===kept))distanceChoice=kept;
 const plan=snapshot();if(!plan||!saved||key(plan)!==saved.key||!engine.prime?.(plan,saved.result)){distanceChoice=before;return false;}
 // The section for these conditions may already be on the page without results: build it again from the kept result.
 condition='';scheduleMount();return true;};
AstroNotesCandidatePicker.restoreSearchFrame=plan=>{returnedSearchFrame=plan?{lens:plan.lens,identity:uiKey(plan)}:null;};
AstroNotesCandidatePicker.registeredPlan=fallback=>mainWorkspace()||typeof placeSheetFor!=='undefined'&&placeSheetFor==='skymap'?snapshot()||fallback:fallback;
// Registered rows keep their original selection action, but use the same full
// request identity and explicit time/lens eligibility as generated rows.
AstroNotesCandidatePicker.registerRegisteredFromSession=(box,rows,legacyPlan,legacyCurrent)=>{
 const selected=snapshot();if(!selected)return;
 const identity=uiKey(selected),eligible=()=>legacyCurrent()&&uiKey(snapshot())===identity;
 const range=AstroNotesCandidateComposition.timeRange(selected),nodes=[...box.children].filter(n=>n.tagName==='BUTTON'&&n.classList.contains('list-item')),kept=[];
 for(let i=0;i<rows.length;i++){
  const row=rows[i],node=nodes[i];if(!node)continue;let allowed=range&&row.event?.at>=range.start&&row.event.at<=range.end&&!(selected.distanceChosen&&AstroNotesCandidateDiscovery.outsideDistance(selected,row.assumedObserver||row.place));
  if(allowed&&selected.lens&&selected.lens.mode!=='unspecified')try{
   const obs=row.assumedObserver,g=obs&&AstroNotesAlign.geometryFrom(obs,selected.target,{partId:selected.partId==='__whole'?null:selected.partId,eyeM:obs.eyeM});
   const st=g&&AstroNotesBodies.state(selected.body,row.event.at,{...obs,elevation:obs.elevation+obs.eyeM});allowed=!!g&&AstroNotesCandidateModel.lensCheck(selected,obs,st,g,AstroNotesAlign).fits;
  }catch{allowed=false;}
  if(!allowed){node.remove();continue;}const click=node.onclick;node.onclick=event=>{if(eligible())click?.call(node,event);};kept.push(row);
 }
 AstroNotesCandidatePicker.registerRegistered(box,kept,selected,eligible);
};

function resultsCurrent(p,node){
 return node===section&&node.isConnected&&contextActive()&&p.authGeneration===mainWorkspace()?.epoch()&&key(snapshot())===key(p);
}
function current(token,p,node){return token===run&&resultsCurrent(p,node);}
function mapAnchor(point){
 const apps=AstroNotesPlan.externalApps;if(!apps||!point||!Number.isFinite(point.latitude)||!Number.isFinite(point.longitude))return null;
 const link=document.createElement('a');link.className='fav-btn tiny';link.textContent='地図アプリで開く';link.href=apps.mapApps.google.url(point.latitude.toFixed(7)+', '+point.longitude.toFixed(7));link.target='_blank';link.rel='noopener';
 link.onclick=e=>{e.preventDefault();apps.requestMap(point,{source:link,isCurrent:()=>link.isConnected});};return link;
}
function syncRecordSave(host,toolbar){
 const share=toolbar.querySelector('.aim-figure-share');if(!share)return;
 const place=share.querySelector('[data-quick-save=place]'),plan=share.querySelector('[data-quick-save=plan]');if(!place||!plan)return;
 let dialog=share.querySelector('#trialRecordSaveSheet'),button=share.querySelector('#trialRecordSave');
 if(!dialog){
  button=document.createElement('button');button.id='trialRecordSave';button.type='button';button.className='trial-record-action';button.setAttribute('aria-label','記録に保存');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');
  button.setAttribute('aria-controls','trialRecordSaveSheet');
  const svg=document.querySelector('#recordsMenu svg').cloneNode(true);svg.removeAttribute('class');svg.setAttribute('width','24');svg.setAttribute('height','24');
  const plus=document.createElementNS('http://www.w3.org/2000/svg','path');plus.setAttribute('d','M19 13v8m-4-4h8');plus.setAttribute('data-record-add','');
  const gap=document.createElementNS('http://www.w3.org/2000/svg','path');gap.setAttribute('d','M19 13v8m-4-4h8');gap.setAttribute('stroke','var(--card)');gap.setAttribute('stroke-width','5');svg.append(gap,plus);button.append(svg);const label=document.createElement('span');label.textContent='記録';
  button.append(label);
  dialog=document.createElement('dialog');dialog.id='trialRecordSaveSheet';dialog.className='sheet trial-record-dialog';dialog.setAttribute('aria-label','記録に保存');dialog.tabIndex=-1;
  const head=document.createElement('div');head.className='sheet-head';const title=document.createElement('strong');title.textContent='記録に保存';const close=document.createElement('button');close.type='button';close.textContent='閉じる';close.setAttribute('data-record-save-close','');
  head.append(title,close);
  const choices=document.createElement('div');choices.className='sheet-body';for(const [option,text] of [[place,'撮影地点に保存'],[plan,'予定に保存']]){const label=document.createElement('span');label.setAttribute('data-save-choice-label','');label.textContent=text;option.append(label);
  option.setAttribute('aria-label',text);option.title=text;choices.append(option);}
  dialog.append(head,choices);share.append(button,dialog);
  button.onclick=()=>{if(!host.closest('#exploreScenePanel')||host.closest('#exploreScenePanel').hidden)return;if(dialog.open&&dialog.matches(':modal'))return;if(dialog.open)dialog.close();dialog.restoreRecordFocus=true;button.setAttribute('aria-expanded','true');showSheet(dialog);};
  close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{if(dialog.open)return;button.setAttribute('aria-expanded','false');if(dialog.restoreRecordFocus&&button.isConnected&&host.closest('#exploreScenePanel'))button.focus({preventScroll:true});});
  dialog.addEventListener('click',e=>{const choice=e.target.closest('[data-quick-save]');if(choice&&!choice.disabled){queueMicrotask(()=>{if(dialog.open)dialog.close();});return;}if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
 }
 const choices=dialog.querySelector('.sheet-body');
 for(const [option,text] of [[place,'撮影地点に保存'],[plan,'予定に保存']]){if(!option.querySelector('[data-save-choice-label]')){const label=document.createElement('span');label.setAttribute('data-save-choice-label','');label.textContent=text;option.append(label);option.setAttribute('aria-label',text);
 option.title=text;}if(option.parentElement!==choices)choices.append(option);}
 const hidden=!!host.closest('#exploreScenePanel')?.hidden;if(button.hidden!==hidden)button.hidden=hidden;button.disabled=place.disabled&&plan.disabled;
}
function syncObserverMap(){
 watchPreview();
 const old=document.getElementById('exploreExternalMap'),s=snapshot(),point=s?.observer,toolbar=document.querySelector('#exploreScenePanel #aimLook .trial-scene-toolbar');
 if(toolbar)globalThis.AstroNotesTrialComposition?.syncToolbar?.(toolbar.closest('#aimLook'));
 if(!toolbar||!point){old?.remove();return;}syncRecordSave(toolbar.closest('#aimLook'),toolbar);
 const next=mapAnchor(point);if(!next){old?.remove();return;}
 if(old?.href===next.href){if(old.parentElement!==toolbar)toolbar.append(old);return;}
 old?.remove();next.id='exploreExternalMap';next.className='trial-map-action';next.setAttribute('aria-label','撮影地点を地図アプリで開く');next.title='地図アプリで開く';next.innerHTML=UI_ICONS.map+'<span>地図</span>';toolbar.append(next);
}
const dateValue=at=>globalThis.AstroNotes.Jst.date(at);
// 0件の日から先を探す時に、一度に調べる日数。
const HUNT_DAYS=7;
let huntNote=null; // 移動先の日の一覧に添える、日送りの結果
const huntDayText=at=>new Date(at).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo',month:'long',day:'numeric',weekday:'short'});
function changeCandidateDay(value){
 const selected=snapshot()||dateSelection();if(!selected||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const start=Date.parse(value+'T00:00:00+09:00');if(!Number.isFinite(start)||dateValue(start)!==value)return false;
 const previous=AstroNotesCandidateDiscovery.day(selected.at);if(start===previous)return true;
 const repeat=hasSearched,family=filterKey(selected);returnSearch=null;stop();run++;
 SkyMapUI.setTime(start+(selected.at-previous));mount();
 if(repeat)autoSearchTimer=setTimeout(()=>{autoSearchTimer=null;const latest=snapshot();if(!latest||filterKey(latest)!==family||AstroNotesCandidateDiscovery.day(latest.at)!==start||!contextActive())return;const button=document.querySelector('#additionalCandidateSearch > button');
 if(button&&!button.disabled&&button.dataset.state!=='searching')button.click();},350);
 return true;
}
function syncCandidateDate(control,p){
 if(mainWorkspace())return;
 if(!dateNavigation){
  dateNavigation=document.createElement('div');dateNavigation.id='candidateDateNavigation';dateNavigation.setAttribute('role','group');dateNavigation.setAttribute('aria-label','候補を探す日');
  Object.assign(dateNavigation.style,{display:'grid',gridTemplateColumns:'44px minmax(0,1fr) 44px',gap:'8px',marginBottom:'14px',alignItems:'center'});
  const prev=document.createElement('button'),next=document.createElement('button'),input=document.createElement('button');
  for(const [b,id,label,text,step]of [[prev,'candidatePreviousDay','前日の候補','‹',-1],[next,'candidateNextDay','翌日の候補','›',1]]){b.type='button';b.className='chip';b.id=id;b.textContent=text;b.setAttribute('aria-label',label);
  Object.assign(b.style,{width:'44px',height:'44px',padding:'0',fontSize:'26px',lineHeight:'1'});b.onclick=()=>{const current=snapshot()||dateSelection();if(current)changeCandidateDay(dateValue(current.at+step*86400000));};}
  input.id='candidateDate';input.type='button';input.className='fav-btn';input.setAttribute('aria-label','カレンダーで候補日を選ぶ');input.setAttribute('aria-haspopup','dialog');
  Object.assign(input.style,{width:'100%',minWidth:'0',maxWidth:'100%',boxSizing:'border-box',height:'44px',minHeight:'44px',fontSize:'16px',textAlign:'center',padding:'8px'});
  dateCalendar=ToolDateTimeBar.calendar({button:input,getAt:()=>dateSelection()?.at??Date.now(),setDay:at=>changeCandidateDay(dateValue(at))});dateCalendar.id='candidateDateCalendar';

  dateNavigation.append(prev,input,next);
 }
 if(dateNavigation.parentNode!==control)control.prepend(dateNavigation);
 const input=dateNavigation.querySelector('#candidateDate');input.dataset.date=dateValue(p.at);ToolDateTimeBar.dateText(input,p.at);
}
function syncWorkspaceSection(panel){
 if(!section?.isConnected)return;
 const dedicated=!!mainWorkspace(),parent=dedicated?(mainWorkspace().newPlacesHost?.()||document.getElementById('candidateWorkspaceAction')):panel;
 if(parent&&section.parentNode!==parent){if(dedicated)parent.prepend(section);else parent.append(section);}
}
function showCandidateProgress(status,label,compact){
 status.removeAttribute('data-announcement');
 if(!compact){
  const progress=globalThis.MyPlacesUI.recordProgress(status,label);
  progress.node.classList.add('candidate-wait');
  return message=>progress.update(undefined,undefined,message);
 }
 const waiting=document.createElement('div'),text=document.createElement('span'),track=document.createElement('div'),fill=document.createElement('span');
 waiting.className='candidate-wait';text.textContent=label;
 track.className='note-progress';track.setAttribute('data-indeterminate','');track.setAttribute('role','progressbar');track.setAttribute('aria-label','検索の進捗');
 fill.className='note-progress-fill';fill.setAttribute('aria-hidden','true');track.append(fill);
 // How many points are done, for the eye only: the live announcement stays as it is.
 const count=document.createElement('span');count.dataset.candidateChecked='';count.setAttribute('aria-hidden','true');
 // Beside the live region, not in it: the count changes all the time.
 waiting.append(text,track);status.replaceChildren(waiting);status.parentElement.querySelector('[data-candidate-checked]')?.remove();status.after(count);
 return (message,checked=0)=>{
  if(text.textContent!==message)text.textContent=message;
  const done=checked?checked.toLocaleString('ja-JP')+'地点を確認':'';if(count.textContent!==done)count.textContent=done;
 };
}
// なぜ候補が無いか。見つからなかった時だけ、確かめた地点の内訳と探した距離を結果の文に添える。
function noCandidateReason(result){
 const c=result.counts,span=result.coverage.span,km=m=>m<9950?(m/1000).toFixed(1)+'km':Math.round(m/1000).toLocaleString('ja-JP')+'km';
 const why=[['建物・地形・木に遮られる',c.blocked],['見通しを確かめられない',c.unverified],['重ならない',c.noOverlap],['構図に合わない',c.outsideFrame],['立つ高さが分からない',c.unknown],['指定した距離の外',c.offDistance],['その時刻に入れない施設',c.facilityClosed]]
  .filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]).map(([text,n])=>text+n.toLocaleString('ja-JP'));
 if(!c.checked)return '';
 const range=span?`対象から${km(span.fromM)===km(span.toM)?km(span.toM):km(span.fromM)+'〜'+km(span.toM)}の`:'';
 return ` ${range}${result.preparedOn?`対象が見える場所として調べてある${c.checked.toLocaleString('ja-JP')}か所を確認`:c.checked.toLocaleString('ja-JP')+'地点を確認'}${why.length?'（'+why.join('・')+'）':''}。`;
}
function keepCandidateFeedbackInView(status){
 const feedback=status.parentElement;
 if(feedback?.id!=='candidateSearchFeedback'||!feedback.parentElement.hasAttribute('data-candidate-searching'))return;
 const rect=feedback.getBoundingClientRect();
 if(!feedback.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)))return;
 // Restoring the search options after the compact progress row can put the
 // outcome under the fixed time controls. Respect a user who has scrolled away.
 requestAnimationFrame(()=>{
  if(!feedback.isConnected||status.hasAttribute('data-announcement')||feedback.closest('[hidden]')||feedback.parentElement.hasAttribute('data-candidate-searching'))return;
  const bar=document.querySelector('#skyMapView .sky-map-footer')?.getBoundingClientRect();
  const available=bar?.height?Math.min(innerHeight,bar.top):innerHeight;
  const overlap=feedback.getBoundingClientRect().bottom-available;
  const scroller=mainWorkspace()?.scroller()||document.scrollingElement;
  if(overlap>=0&&scroller)scroller.scrollTop+=overlap+12;
 });
}
function mount(){
 syncObserverMap();const panel=document.getElementById('recentCandidates'),sheet=document.getElementById('placeSheet');
 if(!panel||!contextActive()){dateRefreshPending=false;if(section){stop();run++;hasSearched=false;AstroNotesCandidatePicker.suspend?.();if(dateCalendar?.open)dateCalendar.close();section.remove();section=null;condition='';}return;}
 const p=snapshot(),id=uiKey(p),main=mainWorkspace();if(main&&homeCondition&&homeCondition!==id)main.reset();homeCondition=id;
 if(p)syncCandidateDate(AstroNotesCandidatePicker.mount(panel,p,{compact:!!main}),p);
 if(section?.isConnected&&condition===id){syncWorkspaceSection(panel);return;}
 if(section&&condition!==id)globalThis.AstroNotesMapWorkspace?.invalidateCandidatePins?.();
 const detailsOpen=!!section?.querySelector('details')?.open,editing=section?.contains(document.activeElement)?document.activeElement.id:null;
 const dropped=runningSearch!==null&&runningSearch!==id;runningSearch=null;
 stop();run++;section?.remove();condition=id;section=document.createElement('section');section.id='additionalCandidateSearch';section.setAttribute('aria-label','撮影候補地点の探索');
 const status=document.createElement('div');status.className='tiny';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 function setStatus(text,announceOnly=false){
  if(!announceOnly)keepCandidateFeedbackInView(status);
  status.toggleAttribute('data-announcement',announceOnly);status.textContent=text;
 }
 const button=document.createElement('button');button.type='button';button.className='fav-btn';button.id='candidateSearchAction';button.setAttribute('aria-controls',main?'exploreSearchResults':'additionalCandidateResults');
 // 0件の日だけ出す。続く日を順に探し、候補がある最初の日へ進む。
 const dayButton=document.createElement('button');dayButton.type='button';dayButton.className='fav-btn';dayButton.id='candidateNextGoodDay';dayButton.hidden=true;
 const resultList=document.createElement('div');resultList.id='additionalCandidateResults';
 const evidence=document.createElement('details');evidence.className='aim-disclosure';evidence.open=detailsOpen;
 const summary=document.createElement('summary');summary.textContent=main?'検索範囲':'候補の条件・注意点・出典';evidence.append(summary);
 if(main){
  const range=document.createElement('span');range.className='candidate-query-range';
  range.textContent=timeChoice==='instant'?'選択した時刻':timeChoice==='window'?windowStart&&windowEnd?windowStart+'〜'+windowEnd:'時間帯を指定':'この日全体';
  const limit=p?.minDistanceM||p?.maxDistanceM;range.textContent+=!limit?'・距離指定なし':'・対象から'+limit/1000+'km'+(p.minDistanceM?'以上':'以内');
  if(p?.seedBand)range.textContent+='・地図の帯';
  if(includeRoads)range.textContent+='・道路含む';
  summary.append(range);
 }
 const description=document.createElement('p');description.className='tiny';description.textContent=(p?.overlapMembers?'選んだ対象のいずれかに重なる地点を探します。':p?.extraTargets?.length?'重ねる対象で探します。ほかの対象は見え方で一緒に確認できます。 ':'')
  +'選択した天体と登録対象の位置・高さから撮影する地域を逆算し、展望台・展望スペース・公園・高台・広場・河川敷を探します。'+(includeRoads?'道路などの地点も含めます。':'')+'建物は近くを通る構図も含みます。見え方で確認できます。';
 if(!main)evidence.append(description);
 const distanceLabel=document.createElement('label');distanceLabel.className='tiny';distanceLabel.textContent='対象からの距離 ';
 const distance=document.createElement('select');distance.id='candidateMinDistance';distance.setAttribute('aria-label','対象からの距離');
 for(const [value,label] of distanceChoices)distance.add(new Option(label,value));
 distance.value=distanceNow(!!p?.composition);distance.onchange=()=>{distanceChoice=distance.value;returnSearch=null;mount();};
 distanceLabel.append(distance);evidence.append(distanceLabel);
 const timeLabel=document.createElement('label');timeLabel.className='tiny';timeLabel.textContent='探索する日時 ';const mode=document.createElement('select');mode.id='candidateSearchMode';mode.setAttribute('aria-label','探索する日時');
 for(const [value,label]of [['day','この日全体'],['instant','選択した時刻'],['window','時間帯を指定']])mode.add(new Option(label,value));mode.value=timeChoice;timeLabel.append(mode);evidence.append(timeLabel);
 const times=document.createElement('div');times.hidden=timeChoice!=='window';for(const [label,id,value]of [['開始','candidateSearchStart',windowStart],['終了','candidateSearchEnd',windowEnd]]){const l=document.createElement('label');l.textContent=label+' ';const input=document.createElement('input');
 input.type='time';input.required=true;input.id=id;input.value=value;input.style.minHeight='44px';
 input.onchange=()=>{returnSearch=null;if(id.endsWith('Start'))windowStart=input.value;else windowEnd=input.value;mount();};l.append(input);times.append(l);}evidence.append(times);mode.onchange=()=>{returnSearch=null;
 timeChoice=mode.value;mount();};
 if(main&&globalThis.AstroNotesMapWorkspace?.centerMode()==='target'){
  const bandLabel=document.createElement('label');bandLabel.className='remember';
  const bandCheck=document.createElement('input');bandCheck.type='checkbox';bandCheck.id='candidateOnlyMapBand';bandCheck.checked=!!onlyMapBand;
  bandLabel.append(bandCheck,'地図の帯の中だけ');evidence.append(bandLabel);
  bandCheck.onchange=()=>{onlyMapBand=bandCheck.checked?mapBandScope(p):null;returnSearch=null;mount();};
 }
 const roads=document.createElement('label');roads.className='remember';const roadCheck=document.createElement('input');roadCheck.type='checkbox';roadCheck.id='candidateIncludeRoads';roadCheck.checked=includeRoads;
 const roadLabel=document.createElement('span');roadLabel.textContent='道路などの地点も含める';roads.append(roadCheck,roadLabel);evidence.append(roads);
 roadCheck.onchange=()=>{includeRoads=roadCheck.checked;returnSearch=null;mount();};
 const notes=document.createElement('p');notes.className='tiny';notes.textContent='地形・建物の収録範囲や高さの精度に限界があります。未確認の見通しを撮影可能と保証しません。樹木・現地の変化・営業時間等は現地条件も確認してください。取得できない情報がある場合は、結果に表示します。';
 const resultNotes=document.createElement('p');resultNotes.className='tiny';
 const credits=document.createElement('p');credits.className='tiny';
 for(const [label,url]of [['© OpenStreetMap contributors (ODbL)','https://www.openstreetmap.org/copyright'],['国土地理院 標高タイル','https://maps.gsi.go.jp/development/demtile.html'],['3D都市モデル（Project PLATEAU）全国の整備都市（2020〜2025年度・国土交通省）を加工して作成','https://www.mlit.go.jp/plateau/site-policy/'],
 ['国土地理院 最適化ベクトルタイル（建物・道路）','https://github.com/gsi-cyberjapan/optimal_bvmap'],
 ['樹高：Meta・WRI High Resolution Canopy Height Maps v2（CC BY 4.0、衛星画像 © Vantor）','https://registry.opendata.aws/dataforgood-fb-forestsv2/'],['町丁目：CODH/e-Stat（2020）','https://geoshape.ex.nii.ac.jp/ka/resource/']]){
 const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener';credits.append(a,' ');}
 const primary=document.createElement('div'),visibleCredits=document.createElement(main?'details':'p');
 visibleCredits.hidden=true;
 if(main){
  primary.className='candidate-search-primary';
  const feedback=document.createElement('div');feedback.id='candidateSearchFeedback';feedback.append(status);
  primary.append(button,feedback,dayButton);section.append(evidence,primary);
  const sourcesTitle=document.createElement('summary');sourcesTitle.textContent='判定の詳細';
  visibleCredits.className='candidate-search-sources';visibleCredits.append(sourcesTitle,description,notes,resultNotes,credits);
  document.getElementById('candidateSearchResultStore').replaceChildren(resultList);
  document.getElementById('candidateSearchCredits').replaceChildren(visibleCredits);
 }else{
  evidence.append(notes,resultNotes);
  visibleCredits.className='tiny';
  for(const [i,title] of [[0,'© OpenStreetMap contributors'],[2,'3D都市モデル（Project PLATEAU）国土交通省 を加工'],[4,'樹高：Meta・WRI（CC BY 4.0）']]){
   const link=credits.children[i].cloneNode(true);link.textContent=title;visibleCredits.append(link,' ');
  }
  evidence.append(credits);section.append(button,status,dayButton,visibleCredits,resultList,evidence);
 }
 panel.append(section);syncWorkspaceSection(panel);
 if(editing&&['candidateMinDistance','candidateSearchMode','candidateSearchStart','candidateSearchEnd','candidateIncludeRoads','candidateOnlyMapBand'].includes(editing))section.querySelector('#'+editing)?.focus({preventScroll:true});
 const missingField=missingSearchTime();
 const band=p?.seedBand;
 const bandMessage=band&&(band.status==='pending'?'地図の帯を計算しています。':band.status==='error'?'地図の帯を取得できませんでした。「地図の帯の中だけ」を外すと候補を探せます。':!band.samples.length?'この日は地図に帯がありません。日付を変えるか、「地図の帯の中だけ」を外してください。':'');
 const valid=p&&AstroNotesBodies.definition(p.body)&&!p.compositionInvalid&&!missingField&&!bandMessage&&AstroNotesCandidateComposition.timeRange(p);
 status.textContent=bandMessage|| (missingField?(missingField.endsWith('Start')?'探索の開始時刻を入力してください。':'探索の終了時刻を入力してください。')
  :!p?'天体・対象・日付を選んでください。':!valid?'指定した日時と構図を確認してください。':'');
 if(dropped)status.textContent='条件が変わったため、前の検索を止めました。'+status.textContent;
 const unreadDays=new Set();
 let huntedDays=0,unreadDay=0,emptyDay=false,hunting=false,continuation=false,hasRun=false,searching=false,failed=false,hasResults=false,items=new Map(),shown=null,publishedRows=0;
 const presentation=AstroNotesLibrary.gate();
 let labelsAttempt=null;
 // A place saved to the records leaves this list at once, and one removed from them comes back.
 againForRecords=()=>{
  if(!shown||searching||!section?.isConnected)return;
  const {result,selected,node,options}=shown;
  present(result,selected,node,run,options);
 };
 function renderAction(){
  button.dataset.state=searching?'searching':'idle';if(!searching)section.querySelector('[data-candidate-checked]')?.remove();
  button.toggleAttribute('data-candidate-started',hasRun);
  button.textContent=searching?'キャンセル':failed?'再試行':continuation?'続きを探す':hasRun?(main?'候補を探し直す':'もう一度確認'):main?'候補を探す':'ほかの候補地点を探す';
  dayButton.hidden=searching||!emptyDay;dayButton.textContent=huntedDays?'さらに先の日を探す':'次に撮れる日を探す';
  button.disabled=!valid;resultList.setAttribute('aria-busy',String(searching));
  if(main){
   primary.toggleAttribute('data-candidate-searching',searching);evidence.hidden=searching;
   section.toggleAttribute('data-results-ready',hasResults&&!searching&&!failed&&!continuation);
  }
 }
 renderAction();
 // partial: rows found so far while the search goes on; the list is replaced, the progress and the action stay.
 async function present(result,selected,node,token,{cancelled=false,interrupted=false,partial=false}={}){
   const ticket=presentation.next(),isPresented=()=>presentation.current(ticket)&&current(token,selected,node);
   // Keep the async commit boundary: a new search queued during cache restore
   // owns the action and rows before this old presentation may touch the DOM.
   await Promise.resolve();
   if(!isPresented()||partial&&!searching)return;
   // Names and coordinates already belong to the verified row. Address/facility
   // labels may arrive later; they must not hold the first selectable result.
   const labels=availableLabels||{};
   if(result.rows.length&&(!availableLabels?.addresses||!availableLabels?.facilities||adviceMissing())){
    // Retry missing labels once on the next search/return, not repeatedly for
    // every progress page. Preserve any labels that did load successfully.
    if(labelsAttempt?.token!==token)labelsAttempt={token,done:false,promise:Promise.all([loadLabels(),adviceOnce()])};
    const attempt=labelsAttempt;
    if(!attempt.done)attempt.promise.then(()=>{
     attempt.done=true;
     if(isPresented()&&(!partial||searching))return present(result,selected,node,token,{cancelled,interrupted,partial});
    }).catch(error=>globalThis.AstroNotesErrors?.note('candidates.labels',error));
   }
   // Rows already shown keep their buttons and new ones wait hidden until the list places them: emptying and
   // refilling the list for every place found made the page jump while searching (2026-11-13, seen on the iPhone).
   // Places already among the user's saved shooting places are shown on the records side only (candidate-picker.js inRecords).
   const rows=[],nodes=[],kept=new Map(),recorded=globalThis.MyPlacesUI?.savedPlaces?.()||[];
   if(!partial)shown={result,selected,node,options:{cancelled,interrupted}};
   for(const raw of result.rows){if(AstroNotesCandidatePicker.inRecords(raw,recorded))continue;const row=AstroNotesCandidateLabels.enrich(raw,labels),town=knownTownAddresses.get(townKey(row.place));
   if(town&&row.labels.address.status!=='matched')setTownAddress(row,town);rows.push(row);
   let item=items.get(row.id);if(!item){item=document.createElement('button');item.type='button';item.className='list-item';item.hidden=true;item.textContent=row.place.name;resultList.append(item);}
   kept.set(row.id,item);nodes.push(item);item.dataset.modelBasis=row.modelEvidence?.kind||'unknown';item.dataset.candidateName=row.place.name;item.dataset.candidateId=row.id;item.dataset.sourceId=raw.id;
    item.onclick=()=>{
    if(!item.isConnected||items.get(row.id)!==item||mainWorkspace()&&!mainWorkspace().selectable()||!resultsCurrent(selected,node)||row.requestKey!==key(selected))return;
    const event={...row.event};delete event.matchMode;const candidate={...row,event};const host=document.getElementById('aimLook'),previous=host?._compose;
    if(host)host._compose={mode:'whole',apply:true};
    if(SkyMapUI.selectCandidate(candidate,context(SkyMapUI.selectionState()),AstroNotesCandidatePicker.previewFor(row))){
     returnSearch=selected.timeSpec?.kind==='window'&&AstroNotesCandidateDiscovery.day(row.event.at)!==AstroNotesCandidateDiscovery.day(selected.at)?{plan:selected,key:key(selected),rowId:row.id,viewAt:row.event.at}:null;
    sheet.close();}else if(host)host._compose=previous;};
   }
   for(const [id,old] of items)if(!kept.has(id))old.remove();items=kept;
   // Published rows belong to the current selection. Starting another batch
   // for that selection only invalidates the previous search's async work.
   AstroNotesCandidatePicker.registerAdditional(resultList,rows,selected,()=>resultsCurrent(selected,node),nodes);
   (availableLabels?.addresses?fillTownAddresses(rows,isPresented):Promise.resolve(false)).then(changed=>{if(changed&&isPresented())AstroNotesCandidatePicker.apply();})
    .catch(error=>globalThis.AstroNotesErrors?.note('candidates.town-address',error));
   // 利用時間を後から読めた時は、入れないと分かった施設を案内の件数からも外す（一覧は candidate-picker が外す）。
   const closed=row=>facilityClosedAt(row),open=rows.filter(r=>!closed(r)),closedPlaces=new Set(result.rows.filter(closed).map(r=>r.sourceEvidence.sourceId)).size;
   hasResults=!!rows.length;publishedRows=result.rows.length;
   if(partial){visibleCredits.hidden=!hasResults;main?.reveal();return;}
   const sourcePending=pendingSourceCount(result.coverage);
   const incomplete=!!result.stalled||interrupted||sourcePending>0;
   continuation=cancelled||interrupted||!!result.canContinue;failed=!cancelled&&incomplete;
   emptyDay=!continuation&&!failed&&!open.length&&selected.timeSpec?.kind==='day'&&!selected.seedBand;
   renderAction();visibleCredits.hidden=!rows.length&&!result.paused;
   const unknown=rows.some(r=>r.quality?.buildingHeights==='estimated'),unknownFrame=rows.some(r=>r.frame?.status==='unknown');
   const placeCount=AstroNotesCandidatePicker.countNewPlaces(result.rows.filter(r=>!closed(r)),recorded,labels.facilities);
   const summaryText=open.length?`${placeCount}か所の新たな撮影地点の候補があります。${unknown?'建物の高さを推定した候補を含みます。':''}${unknownFrame?'全体の画角を確認できない候補を含みます。':''}`
    :closedPlaces?`見つかった施設${closedPlaces}か所は、その時刻に入れません。`
    :result.rows.length?'見つかった撮影地点は記録にあります。新たな撮影地点はまだ見つかっていません。'
    :sourcePending?'情報を取得できず、まだ判定できない地点があります。':result.paused?'まだ新たな撮影地点は見つかっていません。'
    :result.counts.unverified?'確認した範囲では見通しの確かな候補を見つけられませんでした。':'今回確認した範囲では候補がありません。';
   const waitSeconds=Math.max(0,Math.ceil(((result.retryAt||0)-Date.now())/1000));
   const next=sourcePending?(waitSeconds?`${waitSeconds}秒ほど待って情報を再取得できます。`:'確認済みの地点をやり直さず、情報を再取得できます。')
    :result.stalled?'情報の取得が進まないため、ここで停止しました。':interrupted?'取得できなかった範囲があります。'
    :result.pauseReason==='time-budget'?'時間内に確認しきれない地点が残っています。続きを探せます。'
    :result.paused?'未探索の範囲も、続きから探せます。':result.canContinue?'探索を再開できます。':'';
   const tryAnother=main&&!rows.length&&!sourcePending&&!interrupted&&!result.paused&&!result.canContinue?
    (selected.minDistanceM||selected.maxDistanceM?' 日付を変えるか、「対象からの距離」を変えて探せます。':selected.seedBand?' 日付を変えるか、「地図の帯の中だけ」を外して探せます。':' 日付や検索範囲を変えると別の条件で探せます。'):'';
   const hunt=huntNote?.key===key(selected)?huntNote:null,note=hunt?(open.length?hunt.found:'')+hunt.missed:'';
   const [preparedYear,preparedMonth,preparedDate]=(result.preparedOn||'').split('-').map(Number);
   const prepared=preparedMonth?` ${preparedYear}年${preparedMonth}月${preparedDate}日に調べた撮れる場所から出した結果です。`:'';
   setStatus(cancelled?'探索をキャンセルしました。続きから探せます。':note+summaryText+prepared+(main&&!result.rows.length?noCandidateReason(result):'')+(next?' '+next:'')+tryAnother,!!main&&!!open.length&&!cancelled&&!next&&!note);
   // 候補がある時は案内の文を見せないので、いつ探した結果かは一覧の下の見出しに添える。
   const sourcesTitle=main&&visibleCredits.querySelector('summary');if(sourcesTitle)sourcesTitle.textContent='判定の詳細'+(prepared?`（${prepared.trim().replace('です。','')}）`:'');
   const c=result.counts,unverifiedWhy=[c.nearBuilding?`立つ点のすぐ脇に建物${c.nearBuilding}`:'',c.heightUnknown?`建物の高さが分からない${c.heightUnknown}`:'',c.obstacle?`木・橋・高架${c.obstacle}`:''].filter(Boolean).join('・');
   resultNotes.textContent=`見通しを地形と建物で確かめられた地点だけを候補にしています。${c.checked}地点を確認：${c.shown?`候補になる${c.shown}、`:''}遮られる${c.blocked}、`
    +`見通しを確かめられない${c.unverified||0}${unverifiedWhy?`（うち${unverifiedWhy}）`:''}、重なりが見つからない${c.noOverlap||0}、構図に合わない${c.outsideFrame||0}、立つ高さが分からない${c.unknown}${c.facilityClosed?`、その時刻に入れない施設${c.facilityClosed}`:''}。`
    +(sourcePending?`情報取得待ち${sourcePending}件は、確認済みの地点をやり直さず再試行できます。`:'')
    +(result.coverage.timeDeferredPoints?`時間内に確認できなかった${result.coverage.timeDeferredPoints}地点は、ほかの地点の後に再確認します。`:'')
    +(c.sameArea?`同じ公園・道で候補が十分に見つかったため、その200m以内の${c.sameArea}地点は調べていません。`:'')
    +(c.mapRegions||c.mapPoints?`見える場所の地図で、対象の名前のある部分が見えない区画${c.mapRegions||0}を探す前に外し、地点${c.mapPoints||0}を確かめる前に外しました（遮られるに含む）。`:'')
    +'建物の高さはPLATEAUを整備した都市はその高さ、ほかは国土地理院の建物の形と種類から見積もります。木はMeta・WRIの樹高地図（衛星写真からの推定、約2.4m刻み）の高さで判定し、読めないときはOpenStreetMapにある木だけを高さが分からないものとして扱います。橋・高架はOpenStreetMapにあるものだけ、高さが分からないものとして判定します。'
    +`探索地域 ${result.coverage.regions}区画。全地域・全時刻の網羅や実写成功は保証していません。`;
 }
 function beginSearch(token,selected,node){
  stop();controller=new AbortController();resetBudgets();
  watch=setInterval(()=>{if(!current(token,selected,node)){stop();mount();}},250);
 }
 const resetBudgets=()=>{live.resetBudget();footprintGround.resetBudget();treeGround.resetBudget();evaluationBudgetStarted=false;};
 function searchPorts(token,selected,node){
  let placesRevision=null,searchPlaces=[];
  // A search may examine thousands of points. The record snapshot changes
  // only when the shooting-place library is edited or synced.
  const recordPlaces=()=>{
   const api=globalThis.MyPlacesUI,revision=api?.discoveryRevision?.();
   if(revision==null||revision!==placesRevision){searchPlaces=api?.savedPlaces?.()||[];placesRevision=revision;}
   return searchPlaces;
  };
  // The search asks this between every few calculations; rebuilding the page snapshot each time took about a quarter of
  // a phone's search time (2026-11-11). The run and the section are checked every time, the page conditions at most
  // every 250 ms (a change of conditions also restarts the search through mount()).
  // Even that check is asked hundreds of thousands of times, so the clock and the section are read on every 16th (2026-12-27).
  let checkedAt=-Infinity,stillCurrent=true,asked=0;
  const searchCurrent=()=>{if(token!==run)return false;if(asked++&15)return stillCurrent;if(!node.isConnected)return false;const now=performance.now();if(now-checkedAt>=250){checkedAt=now;stillCurrent=current(token,selected,node);}return stillCurrent;};
  return {signal:controller.signal,isCurrent:searchCurrent,onBatchStart:resetBudgets,
   deprioritizePoints:()=>{const recorded=recordPlaces();return point=>AstroNotesCandidatePicker.fixedSurveyedInRecords?.(point,selected.target?.id,recorded)??false;},
   countPlaces:rows=>AstroNotesCandidatePicker.countNewPlaces(rows,recordPlaces(),availableLabels?.facilities)};
 }
 // 選んだ日付は動かさずに翌日から順に探し、候補が1か所見つかった日へ進んで、その日の残りを探す。
 dayButton.onclick=async()=>{
  const selected=snapshot();if(!selected||searching||!emptyDay||condition!==uiKey(selected)||!dayButton.isConnected||!contextActive())return;
  const node=section,token=++run,first=huntedDays+1,last=huntedDays+HUNT_DAYS,DAY=86400000;
  beginSearch(token,selected,node);searching=hunting=true;runningSearch=condition;renderAction();
  const label=n=>`${huntDayText(selected.at+n*DAY)}を探しています…（${n-first+1}/${HUNT_DAYS}日）`,progress=showCandidateProgress(status,label(first),!!main);
  // 読み切れずに先へ進んだ日は、全部示す。
  let found=null,ready=false;const unreadText=()=>[...unreadDays].map(n=>huntDayText(selected.at+n*DAY)).join('・');
  try{
   const ports=searchPorts(token,selected,node);
   for(let n=first;n<=last&&found===null;n++){
    const at=selected.at+n*DAY,plan={...selected,at,timeSpec:timeSpec(at)};progress(label(n));
    const held=engine.cached(plan);
    ready=held?!!held.preparedOn:await recall(plan,()=>current(token,selected,node),ports.signal);if(!current(token,selected,node))return;
    if(!ready)await loadModel();
    const result=ready?engine.cached(plan):await engine.searchRecommended(plan,{...ports,more:unreadDay===n&&!!engine.cached(plan),targetPlaces:1,onProgress:c=>{if(ports.isCurrent())progress(label(n),c.checked);}});
    if(!current(token,selected,node))return;
    if(result.cancelled)throw Error('candidate-day-search-cancelled');
    if(ports.countPlaces(result.rows.filter(row=>!facilityClosedAt(row)))){found=at;unreadDays.delete(n);}
    else if(result.stalled||result.canContinue||pendingSourceCount(result.coverage)>0){
     // 確かめきれない日を「候補なし」として飛ばさない。もう一度押すとその日から続け、2回続けて読めなければ先へ進む。
     unreadDays.add(n);if(unreadDay!==n){unreadDay=n;break;}
    }else unreadDays.delete(n);
    huntedDays=n;
   }
   const missed=unreadDays.size?`${unreadText()}は、情報を取得できず確かめきれない地点があります。`:'';
   if(found===null)setStatus(huntedDays<last?missed+'もう一度押すと、この日から探します。':`${huntDayText(selected.at+last*DAY)}まで、候補が見つかる日はありませんでした。${missed}`);
  }catch(e){if(current(token,selected,node)){globalThis.AstroNotesErrors?.note('candidates.next-day',e);setStatus('候補の情報を取得できませんでした。');}}
  finally{if(token===run){stop();runningSearch=null;searching=hunting=false;if(current(token,selected,node))renderAction();else mount();}}
  if(found===null||token!==run||!current(token,selected,node)||!changeCandidateDay(dateValue(found)))return;
  if(autoSearchTimer!==null)clearTimeout(autoSearchTimer);
  // The found day is already in the cache and on the list; carry on with the rest of that day.
  const moved=uiKey(snapshot());
  huntNote={key:key(snapshot()),found:`${huntDayText(found)}に候補があります。`,missed:`${unreadDays.size?`途中の${unreadText()}は、探した時に情報を取得できず確かめきれていません。`:''}`};
  // 場所カードの答えは1日分がそろっているので、続きを探さない。
  if(ready)return;
  autoSearchTimer=setTimeout(()=>{autoSearchTimer=null;const latest=snapshot();
   if(!latest||uiKey(latest)!==moved||!contextActive())return;const next=document.getElementById('candidateSearchAction');
   if(next&&!next.disabled&&next.dataset.state!=='searching')next.click();},600);
 };
 button.onclick=async()=>{
  const selected=snapshot();if(!selected)return;if(condition!==uiKey(selected)){mount();return;}
  if(!button.isConnected||!contextActive()||main&&!main.selectable())return;dateRefreshPending=false;main?.reveal();
  if(!valid)return;
  if(hunting){
   stop();runningSearch=null;run++;searching=hunting=false;setStatus('次に撮れる日の探索をキャンセルしました。');renderAction();return;
  }
  if(searching){
   stop();runningSearch=null;const token=++run;hasSearched=false;continuation=true;failed=false;searching=false;
   setStatus('探索をキャンセルしました。続きから探せます。');renderAction();
   const completed=engine.cached(selected);if(completed)present(completed,selected,section,token,{cancelled:true}).catch(()=>{});
   return;
  }
  const resuming=continuation,firstTime=!hasRun&&!resuming;
  if(hasRun&&!resuming&&!engine.restart(selected))return;
  // Once the inputs are accepted, keep progress and results next to the search action.
  if(main&&evidence.open)evidence.open=false;
  if(!resuming){
   AstroNotesCandidatePicker.unregister?.(resultList);resultList.replaceChildren();items=new Map();
   hasResults=false;publishedRows=0;shown=null;
  }
  emptyDay=false;huntedDays=unreadDay=0;unreadDays.clear();
  hasRun=true;hasSearched=true;const node=section,token=++run;
  beginSearch(token,selected,node);
  searching=true;runningSearch=condition;failed=false;renderAction();
  visibleCredits.hidden=!hasResults;
  const label='撮影できる地域を計算しています…',updateProgress=showCandidateProgress(status,label,!!main);
  let progressLabel=label,foundPlaces=0,checkedPoints=0;
  const renderProgress=()=>updateProgress(foundPlaces?`新規${foundPlaces}か所 ・ ${progressLabel}`:progressLabel,checkedPoints);
  try{
   let offeredRows=publishedRows;const ports=searchPorts(token,selected,node),searchCurrent=ports.isCurrent;
   // Download the evaluator's data while the search derives its regions and
   // reads candidate places. Evaluation still awaits the complete model.
   if(firstTime&&await recall(selected,()=>current(token,selected,node),ports.signal)){await present(engine.cached(selected),selected,node,token);return;}
   if(!current(token,selected,node))return;
   loadModel().catch(()=>{});
   const result=await engine.searchRecommended(selected,{...ports,more:resuming,onPage:(page,places)=>{
    if(searchCurrent()&&Number.isFinite(places)&&places!==foundPlaces){foundPlaces=places;renderProgress();}
    if(page.rows?.length>offeredRows&&searchCurrent()){offeredRows=page.rows.length;present(page,selected,node,token,{partial:true}).catch(()=>{});}
   },
   onProgress:counts=>{
    if(counts.checked>checkedPoints&&searchCurrent()){checkedPoints=counts.checked;renderProgress();}
    // Provider pages and their geometry checks alternate throughout one search.
    // Keep the live announcement stable until a new candidate count arrives.
    if(progressLabel!==label||counts.stage==='inverse'||!searchCurrent())return;
    progressLabel='撮影候補を確認しています…';renderProgress();
   }});
   if(!current(token,selected,node))return;if(result.cancelled){failed=true;continuation=true;setStatus('候補の情報を取得できませんでした。');return;}
   await present(result,selected,node,token);
  }catch(e){if(current(token,selected,node)){const completed=engine.cached(selected);if(completed)await present(completed,selected,node,token,{interrupted:true});else{setStatus('候補の情報を取得できませんでした。');failed=true;continuation=true;}}}
  finally{if(token===run){stop();runningSearch=null;if(current(token,selected,node)){searching=false;renderAction();}else mount();}}
 };
 if(main?.visible())globalThis.MyPlacesUI?.renderPickerPanel(panel);
 // Returning from another page can build the section before its place is back on the page (seen on wide screens):
 // show the cached results once it is attached, or they would be dropped as stale.
 const cached=p&&engine.cached(p);if(cached){main?.reveal();hasRun=true;hasSearched=true;renderAction();const token=++run,node=section;let frames=0;
  const show=()=>{if(token!==run||node!==section)return;if(node.isConnected)present(cached,p,node,token).catch(()=>{});else if(++frames<300)requestAnimationFrame(show);};show();}
}
AstroNotesCandidatePicker.startMapSearch=()=>{
 // The sheet can open before its deferred mount. Start the current plan, not a previous button.
 mount();
 const button=document.getElementById('candidateSearchAction');
 if(!button?.isConnected)return false;
 if(button.disabled)return snapshot()?.seedBand?.status!=='pending';
 if(!button.hasAttribute('data-candidate-started'))button.click();
 return button.isConnected&&button.hasAttribute('data-candidate-started');
};
let mountFrame=null;const scheduleMount=()=>{if(mountFrame===null)mountFrame=requestAnimationFrame(()=>{mountFrame=null;mount();});};
const picker=document.getElementById('placeSheet');if(picker){new MutationObserver(scheduleMount).observe(picker,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','aria-selected']});picker.addEventListener('close',()=>{if(picker.open)return;
if(mainWorkspace()){scheduleMount();return;}stop();run++;hasSearched=false;if(dateCalendar?.open)dateCalendar.close();AstroNotesCandidatePicker.suspend?.();section?.remove();section=null;condition='';});}
let observedScene=null,previewObserver=null;
function watchPreview(){const scenePanel=document.getElementById('exploreScenePanel');if(!scenePanel||scenePanel===observedScene)return;previewObserver?.disconnect();observedScene=scenePanel;previewObserver=new MutationObserver(()=>{const host=scenePanel.querySelector('#aimLook');
if((scenePanel.hidden||scenePanel.hasAttribute('data-loading')||host?.hidden)&&scenePanel.querySelector('#trialComposition[open],#trialRecordSaveSheet[open]'))document.dispatchEvent(new Event('astronotes-preview-leave'));syncObserverMap();scheduleMount();});
previewObserver.observe(scenePanel,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-loading']});}
// The shared bar owns the selected instant. This adapter only owns cancellation
// and the pending search intent while its native ruler is moving.
document.addEventListener('astronotes-candidate-date-change',event=>{
 if(!mainWorkspace()?.active())return;
 const {changed,settled}=event.detail;
 if(!changed&&!dateRefreshPending)return;
 const repeat=hasSearched||dateRefreshPending;dateRefreshPending=repeat&&!settled;
 returnSearch=null;stop();run++;mount();
 if(mainWorkspace()?.separateRecords||!repeat||!settled)return;
 const selected=snapshot(),identity=uiKey(selected);
 autoSearchTimer=setTimeout(()=>{autoSearchTimer=null;const latest=snapshot();if(!selected||!contextActive()||uiKey(latest)!==identity||engine.cached(latest))return;const button=document.getElementById('candidateSearchAction');
 if(button&&!button.disabled&&button.dataset.state!=='searching')button.click();},350);
});
document.addEventListener('astronotes-preview-leave',()=>{const button=document.getElementById('trialRecordSave');if(button)button.hidden=true;const dialog=document.getElementById('trialRecordSaveSheet');if(dialog?.open){dialog.restoreRecordFocus=false;dialog.close();}});
document.addEventListener('astronotes-search-band-change',()=>{if(onlyMapBand)scheduleMount();});
document.addEventListener('astronotes-search-state',scheduleMount);document.addEventListener('astronotes-composition-change',mount);mount();
})();
