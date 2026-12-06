const createRecordTransfer=function createRecordTransfer({library,cleanFavorite,cleanShape,cleanAlignment,rangeOf,bodyIds,builtins,currentStatus,makeId,now=()=>Date.now()}){
 const FORMAT='astronotes.places',VERSION=1,LIMIT=5000;
 const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const text=(v,n=200)=>typeof v==='string'&&v.length<=n;
 const number=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 const fail=message=>{throw Error(message);};
 const clone=v=>JSON.parse(JSON.stringify(v));
 const bodyValues=value=>value==null?null:Array.isArray(value)&&value.length>0&&value.length<=bodyIds.length&&value.every(x=>bodyIds.includes(x))?[...new Set(value)].sort((a,b)=>bodyIds.indexOf(a)-bodyIds.indexOf(b)):fail('天体の指定を確認してください');
 const savedBodyValues=value=>{try{return bodyValues(value);}catch{return null;}};
 function location(raw){
  if(!object(raw)||!library.point(raw)||!text(raw.name)||!raw.name.trim()||!text(raw.subtitle??'',2000)||!text(raw.note??'',2000))fail('撮影地点の名前・座標を確認してください');
  for(const key of ['elevation','groundManualM'])if(raw[key]!=null&&!number(raw[key],-500,9000))fail('地面の標高を確認してください');
  if(raw.eyeHeightAGL!=null&&!number(raw.eyeHeightAGL,0,700))fail('目線の高さを確認してください');
  const range=raw.eyeHeightRangeAGL==null?null:rangeOf(raw.eyeHeightRangeAGL);if(raw.eyeHeightRangeAGL!=null&&!range)fail('目線の高さの範囲を確認してください');
  const value={name:raw.name.trim(),
   subtitle:raw.subtitle??'',
   note:raw.note??'',
   latitude:raw.latitude,
   longitude:raw.longitude,
   elevation:raw.elevation??null,
   groundManualM:raw.groundManualM??null,
   eyeHeightAGL:raw.eyeHeightAGL??null,
   terrain:raw.terrain??null,
   phenomena:Array.isArray(raw.phenomena)?raw.phenomena:[],
   locationScope:raw.locationScope??'point',
   ...(range?{eyeHeightRangeAGL:range}:{})};
  const cleaned=cleanFavorite({...value,id:'portable-validation'});if(!cleaned)fail('撮影地点の情報を確認してください');
  return Object.fromEntries(Object.keys(value).map(key=>[key,clone(Object.hasOwn(cleaned,key)?cleaned[key]:value[key])]));
 }
 function shapeValue(raw){if(raw==null)return null;const shape=cleanShape(raw);if(!shape)fail('線・範囲の形を確認してください');return shape;}
 function customDefinition(raw){
  if(!object(raw)||!number(raw.heightM,0,1000)||!text(raw.category??'',20))fail('独自対象の高さ・カテゴリを確認してください');
  return {location:location(raw.location),heightM:raw.heightM,category:raw.category??''};
 }
 const targetIdentity=entry=>JSON.stringify([entry.name,entry.latitude,entry.longitude,entry.elevation??null,entry.targetHeightM,entry.targetCategory??'']);
 const shapeAt=(place,shapes)=>{const row=shapes[place.id];return row&&row.latitude===place.latitude&&row.longitude===place.longitude?shapeValue(row.shape):null;};
 const baseIdentity=(place,shape)=>JSON.stringify([location(place),shape]);
 function validate(data){
  if(!object(data)||data.format!==FORMAT||data.version!==VERSION)fail('この撮影地点ファイルには対応していません');
  if(!Array.isArray(data.places)||!data.places.length||data.places.length>LIMIT||!Array.isArray(data.targets)||data.targets.length>LIMIT)fail('撮影地点ファイルの件数・形式を確認してください');
  const targets=new Map();for(const row of data.targets){
   if(!object(row)||!text(row.id)||!row.id||targets.has(row.id)||!text(row.name)||!row.name.trim())fail('対象の参照が重複・欠損しています');
   if(row.kind==='builtin'){if(!text(row.key)||!row.key)fail('対象の参照を確認してください');targets.set(row.id,{id:row.id,kind:'builtin',key:row.key,name:row.name});}
   else if(row.kind==='custom')targets.set(row.id,{id:row.id,kind:'custom',name:row.name,...customDefinition(row)});
   else fail('対象の種類を確認してください');
  }
  const ids=new Set(),places=data.places.map(row=>{
   if(!object(row)||!text(row.id)||!row.id||ids.has(row.id)||!Array.isArray(row.targets)||row.targets.length>500)fail('撮影地点の参照・対象を確認してください');ids.add(row.id);
   const refs=new Set(),bindings=row.targets.map(binding=>{
    if(!object(binding)||!targets.has(binding.ref)||refs.has(binding.ref)||!['seen','partial','hidden'].includes(binding.result))fail('撮影地点に結びつく対象を確認してください');refs.add(binding.ref);
    const a=binding.alignment;if(!object(a)||!['overlap','limb'].includes(a.matchMode)||!['onTop','center','behind'].includes(a.limb)||!(a.partId===null||text(a.partId)))fail('重ね方の指定を確認してください');
    return {ref:binding.ref,result:binding.result,alignment:{partId:a.partId,limb:a.limb,matchMode:a.matchMode}};
   });
   return {id:row.id,location:location(row.location),shape:shapeValue(row.shape),bodies:bodyValues(row.bodies),targets:bindings};
  });
  return {format:FORMAT,version:VERSION,places,targets:[...targets.values()]};
 }
 function exportPlaces({favorites,observations,shapes,placeIds}){
  const selected=new Set(placeIds),places=[],targets=[],refs=new Map();
  for(const favorite of favorites.filter(p=>selected.has(p.id))){
   const bindings=[];for(const key of new Set(observations.filter(r=>r.placeId===favorite.id).map(r=>r.target.key))){
    const record=currentStatus(favorite,key,observations);if(!record||record.removed)continue;
    let ref=refs.get(key);if(!ref){
     ref='t'+(targets.length+1);const builtin=builtins.find(t=>t.id===key);let definition;
     if(builtin)definition={id:ref,kind:'builtin',key,name:builtin.name};
     else {const f=key.startsWith('fav:')&&favorites.find(p=>p.id===key.slice(4));if(!f||!number(f.targetHeightM,0,1000))fail('対象「'+record.target.name+'」の定義がありません。対象を登録し直してください');definition={id:ref,kind:'custom',name:f.name,location:location(f),heightM:f.targetHeightM,category:f.targetCategory??''};
     }
     refs.set(key,ref);targets.push(definition);
    }
    const target=key.startsWith('fav:')?library.targetFromFavorite(favorites.find(p=>p.id===key.slice(4))):builtins.find(t=>t.id===key),alignment=cleanAlignment(target,favorite.recordAlignments?.[key]);
    if(!alignment)fail('「'+favorite.name+'」の重ね方を確認してください');bindings.push({ref,result:record.result,alignment});
   }
   places.push({id:'p'+(places.length+1),location:location(favorite),shape:shapeAt(favorite,shapes),bodies:savedBodyValues(favorite.planningBodies),targets:bindings});
  }
  if(!places.length)fail('撮影地点を選んでください');
  const data={format:FORMAT,version:VERSION,exportedAt:new Date(now()).toISOString(),places,targets};validate(data);return data;
 }
 function prepareImport(data,{favorites,observations,shapes,owner}){
  if(!owner)fail('記録を利用できるアカウントでログインしてください');
  data=validate(data);const nextFavorites=favorites.map(p=>clone(p)),nextObservations=observations.map(r=>clone(r)),nextShapes=Object.assign(Object.create(null),clone(shapes)),changed=new Set(),resolved=new Map(),unresolved=[],report={addedPlaces:0,reusedPlaces:0,duplicatePlaces:0,addedTargets:0,
  reusedTargets:0,addedBindings:0,variantPlaces:0};
  const used=new Set(data.places.flatMap(p=>p.targets.map(t=>t.ref))),ids=new Set([...favorites,...observations].map(x=>x.id));
  const uid=prefix=>{for(let i=0;i<20;i++){const id=makeId(prefix);if(text(id,80)&&id&&!ids.has(id)){ids.add(id);return id;}}return fail('新しい登録IDを作れませんでした');};
  const targetIndex=new Map();for(const p of nextFavorites)if(number(p.targetHeightM,0,1000)){const normalized=cleanFavorite(p);if(normalized&&!targetIndex.has(targetIdentity(normalized)))targetIndex.set(targetIdentity(normalized),p);}
  for(const definition of data.targets.filter(t=>used.has(t.id))){
   if(definition.kind==='builtin'){const target=builtins.find(t=>t.id===definition.key);if(!target){unresolved.push(definition.name);continue;}resolved.set(definition.id,target);}
   else {
    const f=cleanFavorite({...definition.location,id:'portable-validation',targetHeightM:definition.heightM,targetCategory:definition.category||null});if(!f)fail('独自対象の情報を確認してください');const same=targetIndex.get(targetIdentity(f));
    if(same){resolved.set(definition.id,library.targetFromFavorite(same));report.reusedTargets++;}
    else {f.id=uid('target-');nextFavorites.push(f);targetIndex.set(targetIdentity(f),f);changed.add(f.id);resolved.set(definition.id,library.targetFromFavorite(f));report.addedTargets++;}
   }
  }
  // A preview may explain missing definitions; it must never silently discard them.
  for(const place of data.places)for(const b of place.targets){const t=resolved.get(b.ref);if(t&&!cleanAlignment(t,b.alignment))unresolved.push(t.name+'：重ねる位置');}
  if(unresolved.length)return {canImport:false,unresolved:[...new Set(unresolved)],report,places:data.places,changedFavorites:[]};
  const placeIndex=new Map(),recordIndex=new Map(),statusCache=new Map(),originalPlaces=new Set(favorites.map(p=>p.id)),pairKey=(id,key)=>JSON.stringify([id,key]);
  for(const p of nextFavorites){try{const signature=baseIdentity(p,shapeAt(p,nextShapes));if(!placeIndex.has(signature))placeIndex.set(signature,[]);placeIndex.get(signature).push(p);}catch{/* Unrelated legacy data is retained, never used as an identity. */}}
  for(const r of nextObservations){const key=pairKey(r.placeId,r.target.key);if(!recordIndex.has(key))recordIndex.set(key,[]);recordIndex.get(key).push(r);}
  const status=(p,key)=>{const pair=pairKey(p.id,key);if(!statusCache.has(pair))statusCache.set(pair,currentStatus(p,key,recordIndex.get(pair)||[]));return statusCache.get(pair);};
  for(const input of data.places){
   const bindings=input.targets.map(b=>({...b,target:resolved.get(b.ref),alignment:cleanAlignment(resolved.get(b.ref),b.alignment)})),signature=baseIdentity(input.location,input.shape);
   const keys=bindings.map(b=>b.target.key||b.target.id);if(new Set(keys).size!==keys.length)fail('「'+input.location.name+'」の対象が重複しています');
   const sameBase=placeIndex.get(signature)||[];
   const matches=p=>{
    try{if(JSON.stringify(bodyValues(p.planningBodies))!==JSON.stringify(input.bodies))return false;}catch{return false;}
    return bindings.every(b=>{const key=b.target.key||b.target.id,r=status(p,key);return !r||(r.result===b.result&&JSON.stringify(cleanAlignment(b.target,p.recordAlignments?.[key]))===JSON.stringify(b.alignment));});
   };
   let place=sameBase.find(matches);
   if(place){if(originalPlaces.has(place.id))report.reusedPlaces++;else report.duplicatePlaces++;}
   else {place={...input.location,id:uid('point-'),recordRegistered:true,...(input.bodies?{planningBodies:input.bodies}:{})};nextFavorites.push(place);if(!placeIndex.has(signature))placeIndex.set(signature,[]);placeIndex.get(signature).push(place);changed.add(place.id);report.addedPlaces++;
   if(sameBase.length)report.variantPlaces++;if(input.shape)nextShapes[place.id]={latitude:place.latitude,longitude:place.longitude,shape:input.shape};}
   if(!place.recordRegistered){place.recordRegistered=true;changed.add(place.id);}
   const alignments={...(place.recordAlignments||{})};
   for(const binding of bindings){
    const t=binding.target,key=t.key||t.id;if(status(place,key))continue;
    if(binding.alignment.matchMode==='overlap'&&(!binding.alignment.partId||binding.alignment.partId==='__whole')){if(Object.hasOwn(alignments,key)){delete alignments[key];changed.add(place.id);}}else {alignments[key]=binding.alignment;changed.add(place.id);}
    const pair=pairKey(place.id,key),previous=recordIndex.get(pair)||[],stamp=Math.max(now(),...previous.flatMap(r=>[r.createdAt||0,r.updatedAt||0]))+1,record=library.cleanObservation({id:uid('reg-'),placeId:place.id,target:{key,name:t.name,latitude:t.latitude,longitude:t.longitude},observer:place,
    registration:true,removed:false,result:binding.result,date:'',note:'',createdAt:stamp,updatedAt:stamp});if(!record)fail('対象の登録内容を確認してください');nextObservations.push(record);recordIndex.set(pair,[...previous,record]);statusCache.set(pair,record);report.addedBindings++;
   }
   if(Object.keys(alignments).length)place.recordAlignments=alignments;else delete place.recordAlignments;
   if(JSON.stringify(place).length>20000)fail('撮影地点の設定が多すぎて保存できません');
  }
  const k=library.keys(owner);return {canImport:true,unresolved:[],report,places:data.places,favorites:nextFavorites,observations:nextObservations,shapes:nextShapes,changedFavorites:[...changed],entries:[['sorami.favorites',nextFavorites],[k.observations,nextObservations],[k.shapes,nextShapes]]};
 }
 return {format:FORMAT,version:VERSION,maxBytes:5*1024*1024,bodyValues,savedBodyValues,validate,exportPlaces,prepareImport};
};
// Inside MyPlacesUI: portable registrations share the existing atomic store/sync.
let transferDialog=null,transferState=null,transferSequence=0;
const transferNode=(tag,props={},text)=>{const n=document.createElement(tag);Object.assign(n,props);if(text!=null)n.textContent=text;return n;};
const transferAllowed=()=>!!auth?.token&&toolAllowed('records')&&!!viewState.records&&(el('recordsView')?.dataset.tab||'points')==='points';
const transferOwner=()=>JSON.stringify([auth?.loginId,auth?.token,accessState.generation,auth?.tools]);
const transferStamp=()=>JSON.stringify([transferOwner(),favorites,load(),shapeData()]);
function transferPolicy(){return createRecordTransfer({library:AstroNotesLibrary,cleanFavorite,cleanShape:AstroNotesShooting.cleanShape,cleanAlignment:RecordAlignment.clean,rangeOf:RecordHeight.range,bodyIds:AstroNotesBodies.definitions.map(b=>b.id),
builtins:AstroNotesAlign.TARGETS.map(aimWithHeights),currentStatus:(p,key,rows)=>statusOf(p.id,key,rows),makeId:prefix=>prefix+crypto.randomUUID()});}
function transferPlaces(){const ids=new Set(load().map(r=>r.placeId));return favorites.filter(p=>p.recordRegistered||ids.has(p.id)||!!shapeFor(p));}
function transferRefresh(){if(transferDialog?.open&&(!transferAllowed()||transferState?.owner!==transferOwner()))transferDialog.close();}
function transferBuild(){
 if(transferDialog)return;transferDialog=transferNode('dialog',{id:'recordTransferDialog',className:'sheet record-transfer-sheet',tabIndex:-1});transferDialog.setAttribute('aria-labelledby','recordTransferTitle');
 transferDialog.innerHTML='<div class="sheet-head"><strong id="recordTransferTitle">撮影地点の入出力</strong><button type="button" class="chip" data-transfer-close aria-label="閉じる">閉じる</button></div><div class="sheet-body" id="recordTransferContent"></div>';
 document.body.append(transferDialog);transferDialog.querySelector('[data-transfer-close]').onclick=()=>transferDialog.close();
 transferDialog.addEventListener('close',()=>{const opener=transferState?.opener;transferState=null;transferSequence++;el('recordTransferContent').replaceChildren();if(opener?.isConnected)opener.focus({preventScroll:true});});
}
function transferMessage(message,error=false){const n=transferNode('p',{className:error?'warn':'tiny'},message);n.setAttribute('role','status');el('recordTransferContent').append(n);return n;}
function transferCurrent(state){return transferState===state&&transferDialog?.open&&transferAllowed()&&state.owner===transferOwner();}
function openRecordTransfer(opener){
 if(!transferAllowed())return;transferBuild();transferState={owner:transferOwner(),opener};el('recordTransferTitle').textContent='撮影地点の入出力';const content=el('recordTransferContent');content.replaceChildren();
 const exportButton=transferNode('button',{type:'button',className:'list-item transfer-menu-action',id:'recordTransferExport'},'エクスポート'),importButton=transferNode('button',{type:'button',className:'list-item transfer-menu-action',id:'recordTransferImport'},'インポート');
 exportButton.disabled=!transferPlaces().length;exportButton.onclick=()=>transferExport();importButton.onclick=()=>transferImport();content.append(exportButton,importButton);showSheet(transferDialog);
}
function appendRecordTransfer(actions){
 const button=transferNode('button',{type:'button',className:'chip record-transfer-more',id:'recordTransferOpen',title:'撮影地点の入出力'});button.setAttribute('aria-label','撮影地点の入出力');button.setAttribute('aria-haspopup','dialog');
 button.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';button.onclick=()=>openRecordTransfer(button);actions.append(button);
}
async function transferExport(){
 const state=transferState;if(!transferCurrent(state))return;el('recordTransferTitle').textContent='エクスポート';const content=el('recordTransferContent');content.replaceChildren();transferMessage('地点・高さ・対象・天体を保存します。');
 const rows=transferPlaces(),chosen=new Set(rows.map(p=>p.id)),tools=transferNode('div',{className:'transfer-select-tools'}),all=transferNode('button',{type:'button',className:'chip'},'全選択'),none=transferNode('button',{type:'button',className:'chip'},'全解除'),list=transferNode('div',{
 className:'transfer-place-list',id:'recordTransferPlaces'}),save=transferNode('button',{type:'button',className:'fav-btn primary',id:'recordTransferDownload'},'保存');
 const checks=[];const sync=()=>{for(const [id,check]of checks)check.checked=chosen.has(id);save.textContent=chosen.size+'地点を保存';save.disabled=!chosen.size;};
 for(const p of rows){const label=transferNode('label',{className:'transfer-place'}),check=transferNode('input',{type:'checkbox',checked:true}),caption=transferNode('span',{},p.name);check.value=p.id;check.onchange=()=>{if(check.checked)chosen.add(p.id);else chosen.delete(p.id);sync();};
 label.append(check,caption);list.append(label);checks.push([p.id,check]);}
 all.onclick=()=>{for(const p of rows)chosen.add(p.id);sync();};none.onclick=()=>{chosen.clear();sync();};tools.append(all,none);content.append(tools,list,save);sync();
 save.onclick=async()=>{
  if(!transferCurrent(state))return;save.disabled=true;
  try{await AstroNotesAssets.ensureModels();if(!transferCurrent(state))return;const live=transferPlaces();if([...chosen].some(id=>!live.some(p=>p.id===id)))throw Error('撮影地点が変更されました。開き直してください');
   const data=transferPolicy().exportPlaces({favorites,observations:load(),shapes:shapeData(),placeIds:[...chosen]}),blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),link=document.createElement('a');link.href=URL.createObjectURL(blob);
   link.download='AstroNotes-撮影地点-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);transferMessage(chosen.size+'地点をエクスポートしました。');
  }catch(e){if(transferCurrent(state))transferMessage(e.message||'保存できませんでした',true);}finally{if(transferCurrent(state))sync();}
 };
}
function transferImport(){
 const state=transferState;if(!transferCurrent(state))return;el('recordTransferTitle').textContent='インポート';const content=el('recordTransferContent');content.replaceChildren();
 const input=transferNode('input',{type:'file',id:'recordTransferFile',accept:'.json,application/json',hidden:true}),pick=transferNode('button',{type:'button',className:'fav-btn',id:'recordTransferChoose'},'ファイルを選ぶ'),preview=transferNode('div',{id:'recordTransferPreview'});
 pick.onclick=()=>input.click();content.append(pick,input,transferNode('p',{className:'tiny'},'AstroNotesでエクスポートしたJSONファイルに対応しています。'),preview);
 input.onchange=async()=>{
  const file=input.files?.[0];if(!file)return;const sequence=++transferSequence;preview.replaceChildren();pick.disabled=true;const current=()=>transferCurrent(state)&&sequence===transferSequence;
  try{
   const policy=transferPolicy();if(file.size>policy.maxBytes)throw Error('ファイルは5MB以内にしてください');const raw=await file.text();if(!current())return;const source=raw.replace(/^\uFEFF/,'').trimStart(),data=JSON.parse(source);await AstroNotesAssets.ensureModels();if(!current())return;
   const readyPolicy=transferPolicy(),stamp=transferStamp(),plan=readyPolicy.prepareImport(data,{favorites,observations:load(),shapes:shapeData(),owner:auth.loginId});
   const heading=transferNode('h3',{className:'my-title'},plan.places.length+'地点'),summary=transferNode('p',{className:'tiny',id:'recordTransferSummary'});preview.append(heading,summary);
   if(!plan.canImport){summary.textContent='対象の情報が不足しているため取り込めません。';const missing=transferNode('ul');for(const name of plan.unresolved)missing.append(transferNode('li',{},name));preview.append(missing);return;}
   const r=plan.report;summary.textContent='新しい地点 '+r.addedPlaces+'・登録済み '+r.reusedPlaces+'・対象を追加 '+r.addedTargets+'・対象の登録 '+r.addedBindings+(r.duplicatePlaces?'・ファイル内の重複 '+r.duplicatePlaces:'');
   if(r.variantPlaces)preview.append(transferNode('p',{className:'tiny'},'設定が違う'+r.variantPlaces+'地点は、別の撮影地点として追加します。'));
   if(r.addedTargets){const details=transferNode('details',{className:'my-secondary',id:'recordTransferNewTargets'});details.append(transferNode('summary',{},'追加する対象 '+r.addedTargets+'件'));
   for(const p of plan.favorites.filter(p=>Number.isFinite(p.targetHeightM)&&!favorites.some(f=>f.id===p.id))){const row=transferNode('div',{className:'transfer-preview-place'});
   row.append(transferNode('strong',{},p.name),transferNode('span',{className:'tiny'},'地上 '+p.targetHeightM+'m'+(Number.isFinite(p.elevation)?' ・ 標高 '+p.elevation+'m':'')));details.append(row);}preview.append(details);}
   const list=transferNode('div',{className:'transfer-place-list'});
   for(const p of plan.places){const row=transferNode('div',{className:'transfer-preview-place'}),name=transferNode('strong',{},p.location.name),sub=transferNode('span',{className:'tiny'},[p.shape?.type==='area'?'範囲':p.shape?.type==='line'?'線':'点',
   Number.isFinite(p.location.groundManualM??p.location.elevation)?(p.shape?'代表標高 ':'標高 ')+(p.location.groundManualM??p.location.elevation)+'m':'標高未設定',
   p.location.eyeHeightRangeAGL?'地上 '+p.location.eyeHeightRangeAGL.min+'〜'+p.location.eyeHeightRangeAGL.max+'m':'地上 '+(p.location.eyeHeightAGL??1.5)+'m',p.bodies?.map(id=>AstroNotesBodies.definition(id)?.name).join('・'),p.targets.length+'対象'].filter(Boolean).join(' ・ '));row.append(name,sub);
   list.append(row);}preview.append(list);
   const apply=transferNode('button',{type:'button',className:'fav-btn primary',id:'recordTransferApply'},'インポート');preview.append(apply);apply.onclick=()=>{
    if(!current())return;
    try{
     if(stamp!==transferStamp())throw Error('登録内容が変わりました。ファイルを選び直してください');
     if(!plan.changedFavorites.length&&!r.addedPlaces&&!r.addedBindings){notebookNotice='すべて登録済みです';transferDialog.close();renderRecordsHub();return;}
     const queue=pushQueue.slice();for(const id of plan.changedFavorites){const at=queue.findIndex(q=>q.kind==='fav'&&q.id===id),change={kind:'fav',id};if(at<0)queue.push(change);else queue[at]=change;}
     AstroNotesLibrary.transaction(localStorage,[...plan.entries,['sorami.queue',queue]]);favorites=plan.favorites;pushQueue=queue;
    }catch(e){if(current()){apply.disabled=true;preview.append(transferNode('p',{className:'warn',role:'status'},e.message||'取り込めませんでした'));}return;}
    // Storage has committed. A subsequent refresh/sync failure cannot undo it.
    version++;candidateCache.clear();notebookNotice=plan.places.length+'地点をインポートしました';transferDialog.close();
    try{if(typeof RecordSync!=='undefined')RecordSync.kick();changed();aimFillSelects();SkyMapUI?.refreshTargets?.();renderAuthButton();void accountSync().syncNow().catch(()=>{});}
    catch{notebookNotice=plan.places.length+'地点を保存しました。画面を再読み込みしてください';renderRecordsHub();}
   };
  }catch(e){if(current())preview.append(transferNode('p',{className:'warn',role:'status'},e instanceof SyntaxError?'ファイルの形式を確認してください。AstroNotesでエクスポートしたJSONファイルを選んでください。':e.message||'読み込めませんでした'));}
  finally{if(current()){pick.disabled=false;input.value='';}}
 };
}
window.addEventListener('hashchange',transferRefresh);window.addEventListener('popstate',transferRefresh);
function recordSavedBodies(place){return transferPolicy().savedBodyValues(place?.planningBodies);}
function recordBodyKey(place){return JSON.stringify(recordSavedBodies(place));}
function recordBodyDirty(){return sheetState?.ctx==='records'&&sheetState.bodyBaseline!==undefined&&recordBodyKey(sheetState.place)!==sheetState.bodyBaseline;}
function renderRecordBodyPreferences(){
 const s=sheetState;if(!s)return;let details=el('myRecordBodies'),fieldset=el('myPlaceBodies')?.closest('fieldset');if(!fieldset)return;
 if(s.ctx!=='records'){if(details)details.hidden=true;if(fieldset.parentElement!==el('myPlacePlanning'))el('myPlaceFind').before(fieldset);return;}
 if(s.bodyBaseline===undefined)s.bodyBaseline=recordBodyKey(placeOf(s.place.id)||s.place);
 if(!details){details=transferNode('details',{id:'myRecordBodies',className:'my-secondary'});details.append(transferNode('summary'));el('myRecordPickTarget').closest('.my-input-field').before(details);}
 details.hidden=false;if(fieldset.parentElement!==details)details.append(fieldset);fieldset.hidden=false;details.querySelector('summary').textContent='天体：'+(s.bodies.map(id=>AstroNotesBodies.definition(id)?.name).filter(Boolean).join('・')||'指定なし');
}
function saveRecordBodyMetadata(plan,args){
 const next=plan.favorites.find(p=>p.id===args.place.id);if(!next)return plan;const bodies=recordSavedBodies(args.place);
 if(recordBodyKey(next)!==JSON.stringify(bodies)){if(bodies)next.planningBodies=bodies;else delete next.planningBodies;if(!plan.changedFavorites.includes(next.id))plan.changedFavorites.push(next.id);}return plan;
}

const createRecordSort=function createRecordSort({distanceKm,collator=new Intl.Collator('ja',{numeric:true,sensitivity:'base'})}){
 const MODES=[['name','名前順'],['address','住所順'],['near','近い順'],['added','追加順']],DEFAULT='added';
 const valid=mode=>MODES.some(([id])=>id===mode);
 const label=v=>typeof v==='string'?v.normalize('NFKC').trim():'';
 const point=p=>!!p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180&&!(p.latitude===0&&p.longitude===0);
 const text=(a,b)=>!a!==!b?(a?-1:1):collator.compare(a,b);
 function sort(places,mode,origin){
  const rows=places.map((place,index)=>({place,index,name:label(place?.name),address:label(place?.subtitle),km:mode==='near'&&point(origin)&&point(place)?distanceKm(origin.latitude,origin.longitude,place.latitude,place.longitude):null}));
  const added=(a,b)=>b.index-a.index,byName=(a,b)=>text(a.name,b.name)||added(a,b);
  const order={
   name:byName,
   address:(a,b)=>text(a.address,b.address)||byName(a,b),
   near:(a,b)=>!Number.isFinite(a.km)!==!Number.isFinite(b.km)?(Number.isFinite(a.km)?-1:1):(Number.isFinite(a.km)&&a.km-b.km)||byName(a,b),
   added
  }[valid(mode)?mode:DEFAULT];
  return rows.sort(order).map(r=>r.place);
 }
 return {modes:MODES.map(([id])=>id),options:MODES.map(([value,label])=>({value,label})),DEFAULT,valid,point,sort};
};
