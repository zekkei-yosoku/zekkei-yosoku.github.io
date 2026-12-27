// ---------------------------------------------------------------- 記録：撮影ポイントへの入口
function notebookCheck(state=false){return ('<svg class="notebook-check" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
'<rect x="3" y="3" width="18" height="18" rx="4"/>')+(state==='mixed'?'<path d="M7 12h10"/>':state?'<path d="m7 12 3.5 3.5L17 9"/>':'')+'</svg>';
}
let notebookEdit=null,notebookGeneration=AstroNotesLibrary.gate(),notebookNotice='';
function notebookStamp(ids){const selected=new Set(ids);return JSON.stringify([favorites.filter(f=>selected.has(f.id)),load().filter(r=>selected.has(r.placeId)),Object.entries(shapeData()).filter(([id])=>selected.has(id))]);}
function queueFavoriteChanges(ids){
 if(!ids.length)return;
 const sync=accountSync();
 if(typeof sync.queuePushAll==='function')sync.queuePushAll(ids.map(id=>({kind:'fav',id})));
 else for(const id of ids)sync.queuePush('fav',id); // Older cached HTML owns the single-item API.
}
function notebookCommit(mode,state,ids,stamp,targets=[],drafts=[]){
 if(notebookEdit!==state||state.owner!==auth?.token||!toolAllowed('records')||!viewState.records)return false;
 try{
  if(notebookStamp(ids)!==stamp)throw Error('選んだ地点が変更されました。選び直してください');
  const observations=load(),index=recordStatusIndex(observations);
  const plan=AstroNotesLibrary.prepareNotebookBulk({owner:auth.loginId,favorites,observations,shapes:shapeData(),placeIds:ids,mode,targets:targets.map(targetData),drafts,currentTargets:id=>savedTargets(id,index)});
  AstroNotesLibrary.transaction(localStorage,plan.entries);favorites=plan.favorites;
  if(typeof RecordSync!=='undefined')RecordSync.kick();
  queueFavoriteChanges(plan.changedFavorites);
  notebookEdit=null;notebookGeneration.cancel();notebookNotice=ids.length+'地点'+(mode==='delete'?'を記録から削除しました':'に対象を追加しました');
  version++;candidateCache.clear();changed();aimFillSelects();SkyMapUI?.refreshTargets?.();return true;
 }catch(e){state.error=e.message||'保存できませんでした。もう一度お試しください';renderRecordsHub();return false;}
}
function notebookAddTargets(button){
 const state=notebookEdit,ids=[...state.ids],stamp=notebookStamp(ids),generation=notebookGeneration.ticket();
 if(!ids.length)return;
 const targetBaselines=new Map(favorites.map(f=>[f.id,JSON.stringify(f)]));
 const available=new Map([...aimTargetList(),...(state.drafts||[]).map(d=>AstroNotesLibrary.targetFromFavorite(d.entry))].map(t=>[t.key||t.id,t]));
 const selected=(state.targets||[]).map(t=>available.get(t.key||t.id)).filter(Boolean);
 const source=document.createElement('select');
 AstroTargetPicker.open(source,null,button,{multiple:true,selected,drafts:state.drafts||[],title:ids.length+'地点に追加する対象',doneLabel:'選んだ地点に追加',getTargets:()=>aimTargetList().filter(t=>t.id!=='custom'&&finite(t.latitude)&&(t.parts||[]).length),onDone:(targets,drafts)=>{
  if(notebookEdit!==state||!notebookGeneration.current(generation)||state.owner!==auth?.token||!viewState.records)return;
  state.targets=targets;state.drafts=drafts;
  if(!targets.length)return;
  if(targets.some(t=>{const key=t.key||t.id;if(!key.startsWith('fav:')||drafts.some(d=>'fav:'+d.entry.id===key))return false;const id=key.slice(4),current=placeOf(id);return !current||JSON.stringify(current)!==targetBaselines.get(id);})){
   state.error='追加する対象が変更されました。対象を選び直してください';state.targets=[];state.drafts=[];renderRecordsHub();return;
  }
  notebookCommit('add',state,ids,stamp,targets,drafts);
 }});
}
let recordsTargetFilter = '', recordsBodyFilter = '', recordsFilterOwner = null;
function renderRecordsHub() {
  transferRefresh();
  renderOpportunities();
  const host = el('myRecordsHub'); if (!host) return;
  host.replaceChildren();
  if (skyOwner !== auth?.token || !toolAllowed('skymap')) { leaveSky(); skyOwner=auth?.token; }
  if (sheet?.open && sheetState?.ownerToken !== auth?.token) sheet.close();
  if(shapeDialog?.open&&!shapeEditorCurrent())shapeDialog.close();
  // 非表示でも旧アカウントの地点・記録をDOMへ残さない。
  if(notebookEdit&&notebookEdit.owner!==auth?.token){notebookEdit=null;notebookGeneration.cancel();notebookNotice='';}
  if (!auth?.token || !toolAllowed('records')) return;
  // 2026-10-20 ユーザー「不要な説明は消しといて」：冒頭の使い方の一文は出さない（タブ名と中身で分かる）
  const actions = document.createElement('div'); actions.className = 'my-head';
  const add = document.createElement('button'); add.type = 'button'; add.className = 'chip my-add-point'; add.textContent = '追加';add.setAttribute('aria-label','記録を追加');add.title='記録を追加';
  add.onclick = () => { if (auth?.token && toolAllowed('records')) openPlace(null,'records'); };
  if (toolAllowed('skymap')) { const map = document.createElement('button'); map.type = 'button'; map.className = 'chip'; map.textContent = '地図';map.setAttribute('aria-label','地図で場所を探す'); map.onclick = () => navigationHistory.pushRoute('#/skymap'); actions.append(map); }
  // 2026-10-21 ＋は撮影地点の操作行へ。タブで見出し高さを変えない。
  const edit=document.createElement('button');edit.type='button';edit.className='chip';edit.id='notebookEdit';edit.textContent=notebookEdit?'完了':'編集';edit.setAttribute('aria-pressed',String(!!notebookEdit));edit.onclick=()=>{notebookGeneration.cancel();notebookNotice='';
  notebookEdit=notebookEdit?null:{owner:auth.token,ids:new Set(),error:''};renderRecordsHub();};
  actions.append(edit,add);appendRecordTransfer(actions);if(notebookEdit){add.hidden=true;for(const b of actions.children)if(b!==edit&&b!==add)b.hidden=true;actions.classList.add('notebook-edit-head');const count=document.createElement('strong');count.id='notebookCount';
  count.setAttribute('role','status');count.setAttribute('aria-live','polite');count.textContent=notebookEdit.ids.size+'地点を選択中';actions.prepend(count);}
  host.append(actions);
  const list = document.createElement('div'); list.className = 'al my-list'; host.append(list);
  const records = load(), index = recordStatusIndex(records), shapes = shapeData();
  const activeByPlace = new Map(), shapeByPlace = new Map();
  const activeFor = f => {
    if (!activeByPlace.has(f.id)) activeByPlace.set(f.id, targetsSeenFrom(f.id, index).filter(r => r.result !== 'hidden'));
    return activeByPlace.get(f.id);
  };
  const placeShape = f => {
    if (!shapeByPlace.has(f.id)) shapeByPlace.set(f.id, shapeFor(f, shapes));
    return shapeByPlace.get(f.id);
  };
  // Favorites are location candidates, not records. Keep historical records
  // and explicitly saved line/area locations visible without adding bare favorites.
  const recordedPlaces=registeredRecordPlaces(records,placeShape);
  edit.disabled=!recordedPlaces.length;
  if(notebookEdit&&!recordedPlaces.length){notebookEdit=null;notebookGeneration.cancel();return renderRecordsHub();}
  if(recordsFilterOwner!==auth.token){recordsFilterOwner=auth.token;recordsTargetFilter='';recordsBodyFilter='';}
  if(notebookEdit){const ids=new Set(recordedPlaces.map(f=>f.id));for(const id of notebookEdit.ids)if(!ids.has(id))notebookEdit.ids.delete(id);}
  if(notebookEdit)el('notebookCount').textContent=notebookEdit.ids.size+'地点を選択中';
  const filterTargets=[...new Map(recordedPlaces.flatMap(f=>activeFor(f).map(r=>[r.target.key,r.target]))).values()];
  if(!filterTargets.some(t=>t.key===recordsTargetFilter))recordsTargetFilter='';
  const filters=document.createElement('div');filters.className='my-actions';
  const reset=document.createElement('button');reset.type='button';reset.className='chip';reset.textContent='すべて';reset.setAttribute('aria-pressed',String(!recordsTargetFilter&&!recordsBodyFilter));reset.onclick=()=>{recordsTargetFilter='';recordsBodyFilter='';renderRecordsHub();};
  const targetSelect=document.createElement('select');targetSelect.className='fav-in';targetSelect.setAttribute('aria-label','対象で絞り込む');targetSelect.replaceChildren(new Option('すべての対象',''),...filterTargets.map(t=>new Option(t.name,t.key)));targetSelect.value=recordsTargetFilter;
  targetSelect.onchange=()=>{recordsTargetFilter=targetSelect.value;renderRecordsHub();};
  const bodySelect=document.createElement('select');bodySelect.className='fav-in';bodySelect.setAttribute('aria-label','撮りたい天体で絞り込む');bodySelect.replaceChildren(new Option('すべての天体',''),...AstroNotesBodies.definitions.map(b=>new Option(b.name,b.id)));bodySelect.value=recordsBodyFilter;
  bodySelect.onchange=()=>{recordsBodyFilter=bodySelect.value;renderRecordsHub();};
  reset.hidden=!!notebookEdit;if(notebookEdit)filters.classList.add('notebook-edit-filters');
  filters.append(reset,targetSelect,bodySelect,...recordSortControl('recordPlaceSort',renderRecordsHub));host.insertBefore(filters,list);
  if(recordsBodyFilter){const hint=document.createElement('p');hint.className='tiny';hint.textContent='選んだ天体との重なりを調べられる対象がある撮影地点です。';host.insertBefore(hint,list);}
  const visiblePlaces=recordedPlaces.filter(f=>{const active=activeFor(f),matching=active.filter(r=>!recordsTargetFilter||r.target.key===recordsTargetFilter);
  return (!recordsTargetFilter||matching.length)&&(!recordsBodyFilter||planningPairs(matching,[recordsBodyFilter]).length);});
  if(notebookNotice){const notice=document.createElement('p');notice.className='tiny';notice.setAttribute('role','status');notice.textContent=notebookNotice;host.insertBefore(notice,list);}
  if(notebookEdit){
   const state=notebookEdit,bar=document.createElement('div');bar.className='my-actions notebook-bulk';bar.id='notebookBulk';bar.setAttribute('role','group');bar.setAttribute('aria-label','選んだ撮影地点を編集');
   const selectTools=document.createElement('div');selectTools.className='notebook-select-tools';
   const selectedVisible=visiblePlaces.filter(f=>state.ids.has(f.id)).length,allVisible=visiblePlaces.length>0&&selectedVisible===visiblePlaces.length;
   const master=document.createElement('button');master.type='button';master.className='chip';master.id='notebookSelectAll';master.setAttribute('role','checkbox');master.setAttribute('aria-checked',allVisible?'true':selectedVisible?'mixed':'false');master.disabled=!visiblePlaces.length;
   master.innerHTML=notebookCheck(allVisible?true:selectedVisible?'mixed':false);master.append(document.createTextNode(recordsTargetFilter||recordsBodyFilter?'表示中をすべて選択':'すべて選択'));
   master.onclick=()=>{for(const f of visiblePlaces)if(allVisible)state.ids.delete(f.id);else state.ids.add(f.id);state.error='';renderRecordsHub();el('notebookSelectAll')?.focus({preventScroll:true});};selectTools.append(master);
   const clear=document.createElement('button');clear.type='button';clear.id='notebookSelectNone';clear.className='chip';clear.textContent='選択を解除';clear.hidden=!state.ids.size;clear.onclick=()=>{state.ids.clear();state.error='';renderRecordsHub();el('notebookSelectAll')?.focus({preventScroll:true});
   };selectTools.append(clear);host.insertBefore(selectTools,list);
   const action=(id,label,run)=>{const b=document.createElement('button');b.type='button';b.className='chip';b.id=id;b.textContent=label;b.onclick=run;bar.append(b);return b;};
   const addTargets=action('notebookAddTargets','対象を一括追加',()=>notebookAddTargets(addTargets));addTargets.disabled=!state.ids.size;
   const remove=action('notebookDelete','削除',()=>{
    if(notebookEdit!==state||state.owner!==auth?.token||!state.ids.size)return;
    const ids=[...state.ids],stamp=notebookStamp(ids);
    if(!confirm(ids.length+'地点を記録から削除しますか？\nこの地点の対象登録・観測記録・線と範囲を削除します。お気に入りの候補と予定は残ります。'))return;
    notebookCommit('delete',state,ids,stamp);
   });remove.disabled=!state.ids.size;remove.style.color='var(--red)';
   host.append(bar);
   if(state.error){const error=document.createElement('p');error.id='notebookBulkError';error.className='warn';error.setAttribute('role','status');error.textContent=state.error;host.insertBefore(error,list);}
  }
  filters.hidden=!recordedPlaces.length;
  let matches=0;
  if (!recordedPlaces.length) { const empty=document.createElement('div'),title=document.createElement('strong'),how=document.createElement('p'),canFind=screenAllowed('framing')&&screenAllowed('skymap');
   empty.className='answer-empty';title.textContent='撮影地点はまだありません';how.className='tiny';
   how.textContent=(canFind?'探すで見つけた地点を記録すると、ここに並びます。':'')+'場所が決まっていれば「追加」から登録できます。';empty.append(title,how);list.append(empty);
   if(canFind){const find=document.createElement('button');find.type='button';find.className='fav-btn primary';find.textContent='撮影機会を探す';find.onclick=()=>navigationHistory.pushRoute('#/explore');empty.append(find);} }
  for (const f of sortRecordPlaces(recordedPlaces)) {
    const active=activeFor(f);
    const matching=active.filter(r=>!recordsTargetFilter||r.target.key===recordsTargetFilter);
    if(recordsTargetFilter&&!matching.length)continue;
    if(recordsBodyFilter&&!planningPairs(matching,[recordsBodyFilter]).length)continue;
    matches++;
    const row = document.createElement('button'); row.type = 'button'; row.className = 'list-item my-place-row';
    const name = document.createElement('strong'); name.textContent = f.name;
    const sub = document.createElement('span'); sub.className = 'tiny sub-line';
    const targets=active, shape=placeShape(f);
    sub.textContent=shape?shapeName(shape)+' ・ ':'';sub.textContent+=targets.length?`対象${targets.length}件 ・ ${targets.map(r=>r.target.name).join('・')}`:'対象は未登録';
    row.dataset.notebookPlace=f.id;
    if(notebookEdit){const state=notebookEdit;row.setAttribute('role','checkbox');row.setAttribute('aria-checked',String(state.ids.has(f.id)));row.insertAdjacentHTML('beforeend',notebookCheck(state.ids.has(f.id)));}
    row.append(name, sub); row.onclick = () => {if(notebookEdit){const state=notebookEdit;if(state.ids.has(f.id))state.ids.delete(f.id);else state.ids.add(f.id);state.error='';state.targets=[];state.drafts=[];renderRecordsHub();
    [...el('myRecordsHub').querySelectorAll('[data-notebook-place]')].find(r=>r.dataset.notebookPlace===f.id)?.focus({preventScroll:true});return;}openPlace(f, 'records');if(recordsBodyFilter){sheetState.bodies=[recordsBodyFilter];
    for(const check of sheet.querySelectorAll('[data-planning-body]'))check.checked=check.value===recordsBodyFilter;}};
    const group=document.createElement('div');group.className='journey-place-row';group.append(row);
    if(!notebookEdit&&planningPairs(targets,recordsBodyFilter?[recordsBodyFilter]:['sun','moon']).length){const find=document.createElement('button');find.type='button';find.className='chip journey-place-find';find.textContent='重なる日';find.setAttribute('aria-label',f.name+'の重なる日を一覧で見る');
    find.onclick=()=>openOpportunityList(f.id,recordsBodyFilter?[recordsBodyFilter]:['sun','moon']);group.append(find);}list.append(group);
  }
  if(recordedPlaces.length&&!matches){const empty=document.createElement('p');empty.className='tiny';empty.textContent='この条件の撮影地点はありません。';list.append(empty);}
  // 2026-10-20 ユーザー「出し方を変えた方がいいのも最適化して」：保存先の説明は常に出さず、データの控えの中へ

}
async function openFromRecords(place, target = null, row = null) {
  if (!screenAllowed('framing')) return;
  const token = auth?.token, openedSheet = sheetState;
  try {
    await AstroNotesAssets.ensureModels();
    if (token !== auth?.token || !screenAllowed('framing') || sheetState !== openedSheet || !sheet?.open || !viewState.records) return false;
    if (sheet?.open && sheetState === openedSheet) sheet.close();
    if(row?.shapeType)globalThis.TrialExplore?.preferMap();
    navigationHistory.pushRoute('#/aim');
    if (target) openWith(place, target, row, 'aim'); else openInAim(place, row);
  } catch { const error = sheet?.open ? el('myRecordError') : document.createElement('p'); error.textContent = '構図を開けませんでした。もう一度お試しください'; error.hidden = false; error.setAttribute('role','status'); if (!sheet?.open) el('myRecordsHub')?.append(error); }
}

