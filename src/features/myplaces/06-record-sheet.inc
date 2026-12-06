// ---------------------------------------------------------------- 撮影ポイントの画面（記録と次に重なる日）
let sheet = null, sheetState = null, sheetToken = 0, undoRec = null;
// A place can have many visible targets; celestial bodies are planning filters,
// never a restriction on the saved visibility observation.
const inputRoleIcon = role => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><use href="#input-icon-${role}"/></svg>`;
function planningPairs(records, bodies) {
  return records.filter(r => r.result !== 'hidden').flatMap(record => bodies.filter(body => {
    if (!AstroNotesBodies.definition(body)) return false;
    return AstroNotesAccess.canFrame(toolAllowed, record.target.key, body);
  }).map(body => ({record, body})));
}
function recordGroups(records) {
  const groups=new Map();
  for(const r of records){if(!groups.has(r.target.key))groups.set(r.target.key,[]);groups.get(r.target.key).push(r);}
  return [...groups.values()].map(rows=>{rows.sort((a,b)=>when(b)-when(a)||b.updatedAt-a.updatedAt);return {latest:rows[0],records:rows};});
}
const targetData=t=>({key:t.key||t.id,name:t.name,latitude:t.latitude,longitude:t.longitude});
const targetSetKey=targets=>JSON.stringify(targets.map(targetData).sort((a,b)=>a.key.localeCompare(b.key)));
const savedTargets=(placeId,index)=>targetsSeenFrom(placeId,index).filter(r=>r.result!=='hidden').map(r=>targetData(r.target));
const draftChanged=()=>!!sheetState&&(recordBodyDirty()||recordHeightDirty()||recordAlignmentDirty()||(sheetState.targetDrafts||[]).length>0||sheetState.newPlace||(sheetState.place.name||'').trim()!==sheetState.initialName||targetSetKey(sheetState.draftTargets)!==sheetState.baseline||
shapeKey(sheetState.draftShape)!==shapeKey(sheetState.initialShape));
function addDraftTarget(t){
  if(!sheetOwnerMatches()||!t)return;
  if(!sheetState.draftTargets.some(x=>x.key===(t.key||t.id)))sheetState.draftTargets.push(targetData(t));
  el('myRecordTarget').value='';el('myRecordError').hidden=true;el('myRecordSaved').hidden=true;renderSheet();
}
function showRecordEditor(){if(!sheetOwnerMatches())return;el('myTargetPicker').hidden=false;el('myRecordAdd').hidden=true;}
function discardDraft(){if(draftChanged()&&!confirm('変更を保存せず閉じますか？'))return false;return true;}
function registrationChanges(place,before,after,now=Date.now()){return AstroNotesLibrary.registrationChanges(place,before,after,now);}
const recordCoordinates=p=>`${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`;
const sameRecordLocation=(a,b)=>AstroNotesLibrary.point(a)&&AstroNotesLibrary.point(b)&&recordCoordinates(a)===recordCoordinates(b);
const recordPlaceName=s=>(s.place.name||'').trim()||s.locationName||recordCoordinates(s.place);
function recordLocationName(name,address){
 const label=typeof name==='string'?name.trim():'';
 const normalized=text=>text.normalize('NFKC').replace(/[\s,、・]/g,'');
 if(!label||normalized(label)===normalized(address)||AstroNotesTerrain.parseLatLon(label))return '';
 return /^(?:現在地|地図で(?:選んだ|置いた)地点|緯度経度)(?:$|\s)/.test(label)?'':label;
}
function ensureRecordLocation(){
 if(!draftPoint())return;
 const s=sheetState,key=recordCoordinates(s.place);
 if(s.locationKey===key)return;
 s.locationAbort?.abort();s.locationKey=key;s.locationPending=true;
 const selected=sameRecordLocation(s.locationSelection,s.place)?s.locationSelection:null;
 const address=selected?.address||selected?.savedPlace?.subtitle||selected?.subtitle||'';
 const selectedName=(selected?.scope||selected?.locationScope)==='area'?'':recordLocationName(selected?.name,address);
 s.locationLabel=address||key;s.locationSuggestion=selectedName;s.locationName=selectedName||s.locationLabel;
 if(!s.place.id&&address)s.place.subtitle=address;
 const controller=new AbortController();s.locationAbort=controller;
 const current=()=>sheetState===s&&sheetOwnerMatches()&&sheet.open&&s.locationKey===key&&s.locationAbort===controller;
 const timer=setTimeout(()=>controller.abort(),5000);
 nearName(s.place.latitude,s.place.longitude,{signal:controller.signal}).then(near=>{
  if(!current())return;
  const area=near.area||address;
  s.locationLabel=area||key;
  s.locationSuggestion=recordLocationName(selectedName,area)||recordLocationName(near.name,area);
  s.locationName=s.locationSuggestion||area||key;
  if(!s.place.id&&area)s.place.subtitle=area;
 }).catch(()=>{/* 取得済みの施設名と住所で編集を続ける。 */}).finally(()=>{
  clearTimeout(timer);
  if(!current())return;
  s.locationPending=false;renderSheet();
 });
}
function buildSheet() {
  sheet = document.createElement('dialog'); sheet.className = 'sheet'; sheet.id = 'myPlaceSheet'; sheet.tabIndex = -1; sheet.setAttribute('aria-labelledby', 'myPlaceTitle');
  sheet.innerHTML = `<div class="sheet-head"><strong id="myPlaceTitle">記録を追加</strong><button type="button" data-close aria-label="閉じる">閉じる</button></div>
  <div class="sheet-body">
    <p id="myPlanningPlace" class="journey-planning-place" hidden></p>
    <div class="my-input-field"><div class="condition-label">${inputRoleIcon('observer')}<span>撮影地点</span></div><button type="button" class="my-location-value" id="myPlaceName" aria-label="撮影地点を選ぶ"></button><label id="myNewPlaceNameLabel" hidden><span class="tiny">名前（任意）</span>\
<input class="my-location-value" id="myNewPlaceName" maxlength="200" placeholder="空欄なら地点名を使います" aria-label="名前（任意）"></label></div>
    <div class="my-actions"><button type="button" class="chip" id="myShapeEdit">点・線・範囲</button><span class="tiny" id="myShapeSummary"></span></div><div id="myRecordLocationConfirm" hidden><p class="tiny">保存していない対象の編集を戻して、撮影地点を変更しますか？</p>\
<button type="button" class="chip" id="myRecordLocationChange">変更する</button><button type="button" class="chip" id="myRecordLocationKeep">戻る</button></div>
    <div class="my-input-field"><div class="condition-label">${inputRoleIcon('target')}<span>対象</span></div><button type="button" class="my-location-value" id="myRecordPickTarget" aria-label="対象を選んで追加">対象を追加</button></div>
    <select id="myRecordTarget" hidden aria-label="対象"></select><button id="myRecordAdd" type="button" hidden>対象を追加</button><div id="myTargetPicker" hidden></div>
    <div id="myPlaceRecords"></div>
    <p class="warn" id="myRecordError" role="status" hidden></p><button type="button" class="chip" id="myRecordReuse" hidden>登録済みの地点で編集を続ける</button><p class="tiny" id="myRecordSaved" role="status" hidden></p>
    <div class="my-actions"><button type="button" class="fav-btn primary" id="myRecordSave">まとめて保存</button><button type="button" class="chip" id="myRecordCancel">キャンセル</button></div>
    <p class="tiny muted">対象はこの端末に保存し、ログイン中に同期します。登録日は保存時に自動で残します。</p>
    <details id="myPlacePlanning" class="my-secondary"><summary>この場所から撮る</summary><fieldset class="my-body-options"><legend class="condition-label">${inputRoleIcon('body')}<span>天体</span><span class="tiny">複数選択可</span></legend><div id="myPlaceBodies"></div></fieldset>\
<button type="button" class="chip" id="myPlaceFind">次に重なる日を探す</button><h3 class="my-title">次に重なる日</h3><div class="al my-list" id="myPlaceNext"></div></details>
    <details id="myPlaceDetails" class="my-secondary"><summary>場所の詳細</summary><p class="tiny" id="myPlaceSub"></p></details>
  </div>`;
  document.body.append(sheet);buildRecordHeight();
  sheet.querySelector('[data-close]').onclick = () => {if(discardDraft())sheet.close();};
  sheet.addEventListener('cancel',e=>{if(!discardDraft())e.preventDefault();});
  el('myRecordAdd').onclick=()=>el('myRecordPickTarget').click();
  el('myPlaceName').onclick=()=>{if(sheetOwnerMatches())openShapeEditor();};
  el('myRecordLocationChange').onclick=()=>{if(!sheetOwnerMatches())return;el('myRecordLocationConfirm').hidden=true;openPlaceSheet('records');};
  el('myRecordLocationKeep').onclick=()=>{el('myRecordLocationConfirm').hidden=true;el('myPlaceName').focus();};
  el('myRecordCancel').onclick=()=>{sheetState.draftTargets=sheetState.initialTargets.map(t=>({...t}));sheetState.targetDrafts=[];el('myTargetPicker').hidden=true;el('myRecordAdd').hidden=true;el('myRecordError').hidden=true;el('myRecordSaved').hidden=true;sheet.close();};
  if(window.AstroTargetPicker)el('myRecordTarget').hidden=true;
  el('myRecordTarget').onchange=()=>addDraftTarget(resolveTarget(el('myRecordTarget').value));
  el('myRecordSave').onclick=saveRecord;
  el('myShapeEdit').onclick=()=>openShapeEditor();
  el('myNewPlaceName').oninput=()=>{if(sheetOwnerMatches()){sheetState.nameEdited=true;sheetState.place.name=el('myNewPlaceName').value;el('myRecordSaved').hidden=true;el('myRecordSave').disabled=!draftPoint()||!!sheetState.locationPending||!draftChanged();}};
  sheet.addEventListener('close', () => { sheetState?.locationAbort?.abort();sheetToken++; undoRec = null; });
  for (const body of AstroNotesBodies.definitions) {
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.value=body.id;check.dataset.planningBody=body.id;
    check.onchange=()=>{if(!sheetOwnerMatches())return;sheetState.bodies=[...sheet.querySelectorAll('[data-planning-body]:checked')].map(n=>n.value);if(sheetState.ctx==='records'){if(sheetState.bodies.length)sheetState.place.planningBodies=sheetState.bodies.slice();
    else delete sheetState.place.planningBodies;}sheetState.planningRequested=false;renderSheet();};
    label.append(check,document.createTextNode(body.name));el('myPlaceBodies').append(label);
  }
  el('myPlaceFind').onclick=()=>{if(!sheetOwnerMatches())return;if(sheetState.ctx==='records'){if(draftChanged()||!sheetState.place.id)return;openOpportunityList(sheetState.place.id,sheetState.bodies);return;}sheetState.planningRequested=true;renderSheet();};
  el('myPlacePlanning').addEventListener('toggle',()=>{if(!sheetOwnerMatches())return;if(el('myPlacePlanning').open)renderSheet();else{sheetToken++;sheetState.planningRequested=false;}});
  el('myRecordPickTarget').onclick = () => {
    if (!sheetOwnerMatches()) { sheet.close(); return; }
    AstroTargetPicker.open(el('myRecordTarget'),null,el('myRecordPickTarget'),{multiple:true,selected:sheetState.draftTargets,getTargets:targetChoices,drafts:sheetState.targetDrafts||[],onDone:(targets,drafts)=>{
      if(!sheetOwnerMatches())return;sheetState.draftTargets=targets.map(targetData);sheetState.targetDrafts=drafts;el('myRecordSaved').hidden=true;renderSheet();
    }});
  };

}
const sheetOwnerMatches = () => !!auth?.token && sheetState?.ownerToken === auth.token;
function openPlace(place, ctx, targetKey = null, options = {}) {
  if (!sheet) buildSheet();
  sheet.dataset.planningOnly=String(!!options.planningOnly);
  place=place||{id:null,name:'',latitude:null,longitude:null};
  const current = ctx === 'sky' ? skySession?.target?.id : aim.target?.id;
  const initialTargets=savedTargets(place.id),initialShape=shapeFor(place);
  sheetState = {locationSelection:place.id?null:place,
   planningOnly:!!options.planningOnly,
   initialName:(place.name||'').trim(),
   targetDrafts:[],
   initialShape,
   draftShape:initialShape,
   shapeBaseline:shapeKey(initialShape),
   initialTargets,
   baseline:targetSetKey(initialTargets),
   draftTargets:initialTargets.map(t=>({...t})),
   place:{...place,
  name:place.id?place.name:''},ctx, ownerToken: auth?.token, bodies:ctx==='records'?(recordSavedBodies(place)||[aim.body]):[ctx === 'sky' ? (skySession?.body || 'sun') : aim.body], planningRequested:false };
  if(el('myRecordBodies'))el('myRecordBodies').open=false;
  el('myPlaceTitle').textContent = initialTargets.length?'記録を編集':'記録を追加';
  el('myRecordLocationConfirm').hidden=true;
  el('myPlaceName').textContent = place.name||'撮影地点を選ぶ';el('myPlaceName').classList.toggle('is-empty',!place.id);
  for(const check of sheet.querySelectorAll('[data-planning-body]'))check.checked=sheetState.bodies.includes(check.value);
  el('myPlaceSub').textContent = [place.subtitle, finite(place.latitude)&&finite(place.longitude)?`${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`:'', finite(place.elevation) ? `標高 ${place.elevation}m` : '標高不明', recordHeightText(place) ].filter(Boolean).join(' ・ ');
  const choices = targetChoices(), select = el('myRecordTarget');
  select.replaceChildren(new Option('対象を選ぶ', ''), ...choices.map((t) => new Option(t.name, t.id)));
  const want = targetKey || (ctx === 'records' ? null : current);
  if (want) select.value = choices.some((t) => t.id === want) ? want : '';
  el('myRecordError').hidden=true;el('myRecordReuse').hidden=true;el('myRecordSaved').hidden=true;el('myTargetPicker').hidden=true;el('myRecordAdd').hidden=true;
  for(const id of ['myPlacePlanning','myPlaceDetails'])el(id).open=false;
  if(want&&resolveTarget(want))addDraftTarget(resolveTarget(want));else renderSheet();
  if (!sheet.open) showSheet(sheet);
}
function renderSheet() {
  renderRecordBodyPreferences();
  recordAlignmentInit();applyRecordAlignments();renderRecordHeight();
  const { place, ctx } = sheetState, token = ++sheetToken, list = load();
  el('myPlanningPlace').hidden=!sheetState.planningOnly;if(sheetState.planningOnly){el('myPlaceTitle').textContent='次に重なる日';el('myPlanningPlace').textContent=place.name+' ・ 地上から '+(place.eyeHeightAGL??1.5)+'m';}
  el('myPlaceSub').textContent=[place.subtitle,finite(place.latitude)&&finite(place.longitude)?`${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`:'',finite(place.elevation)?`標高 ${place.elevation}m`:'標高不明',recordHeightText(place)].filter(Boolean).join(' ・ ');
  const recs=el('myPlaceRecords');recs.replaceChildren();
  ensureRecordLocation();
  el('myNewPlaceNameLabel').hidden=!draftPoint();el('myPlaceName').hidden=false;
  const nameField=el('myNewPlaceName'),name=place.id||sheetState.nameEdited?place.name||'':sheetState.locationSuggestion||'';
  if(nameField.value!==name)nameField.value=name;
  el('myPlaceName').textContent=draftPoint()?(sheetState.locationLabel||recordCoordinates(place)):'撮影地点を選ぶ';
  el('myPlaceName').setAttribute('aria-label',draftPoint()?'撮影地点：'+el('myPlaceName').textContent+'、地図で変更':'撮影地点を選ぶ');el('myPlaceName').classList.toggle('is-empty',!draftPoint());
  el('myShapeEdit').hidden=!draftPoint();el('myShapeEdit').disabled=false;el('myShapeEdit').textContent=shapeName(sheetState.draftShape)+' ・ 地図で編集';el('myShapeSummary').textContent=sheetState.draftShape?sheetState.draftShape.vertices.length+'点をつないだ'+shapeName(sheetState.draftShape):'';
  if(!sheetState.draftTargets.length){const p=document.createElement('p');p.className='tiny';p.textContent=draftPoint()?'ここから見える対象を追加できます。複数選べます。':'撮影地点を選び、そこから見える対象を追加します。';recs.append(p);}
  for(const t of sheetState.draftTargets){
    const row=document.createElement('div');row.className='fav-row my-draft-target';const text=document.createElement('div');text.className='my-record';const name=document.createElement('strong');name.textContent=t.name;text.append(name);
    const stamps=list.filter(r=>r.placeId===place.id&&r.target.key===t.key&&!r.removed&&r.createdAt>0).map(r=>r.createdAt);
    const sub=document.createElement('span');sub.className='tiny sub-line';sub.textContent=stamps.length?'登録日 '+new Date(Math.min(...stamps)+32400000).toISOString().slice(0,10).replaceAll('-','/'):'未保存';text.append(sub);
    const remove=document.createElement('button');remove.type='button';remove.className='chip';remove.textContent='外す';remove.setAttribute('aria-label',t.name+'を対象から外す');remove.onclick=()=>{if(!sheetOwnerMatches())return;sheetState.draftTargets=sheetState.draftTargets.filter(x=>x.key!==t.key);
    el('myRecordSaved').hidden=true;renderSheet();};row.append(text,remove);appendRecordAlignment(row,t);recs.append(row);
  }
  el('myRecordSave').disabled=!draftPoint()||!!sheetState.locationPending||!draftChanged()||!!sheetState.heightLoading||!applyRecordHeightDraft()||!applyRecordAlignments();el('myRecordPickTarget').disabled=!draftPoint();el('myPlacePlanning').hidden=!place.id||draftChanged();
  el('myPlaceDetails').hidden=!place.id;if(!draftChanged())el('myRecordLocationConfirm').hidden=true;
  const next = el('myPlaceNext'); next.replaceChildren();
  if(!el('myPlacePlanning').open)return;
  const seen = targetsSeenFrom(place.id).filter((r) => r.result !== 'hidden');
  const pairs=planningPairs(seen,sheetState.bodies);
  el('myPlaceFind').disabled=!pairs.length;el('myPlaceFind').hidden=false;el('myPlaceBodies').closest('fieldset').hidden=false;el('myPlaceNext').previousElementSibling.hidden=false;if(ctx==='records'){el('myPlaceFind').disabled=!pairs.length||draftChanged()||!place.id;
  el('myPlaceFind').textContent=draftChanged()?'保存後に確認':'重なる日';next.hidden=true;next.previousElementSibling.hidden=true;return;}el('myPlaceFind').textContent='次に重なる日を探す';next.hidden=false;
  if (!seen.length || !pairs.length || !sheetState.planningRequested) {
    const p=document.createElement('p');p.className='tiny';
    p.textContent=!seen.length?'見えた対象を追加すると、次に重なる日を探せます。':!sheetState.bodies.length?'調べたい天体を選んでください。':!pairs.length?'選んだ天体と対象は、現在の権限では構図に使えません。':'この場所から見えた対象ごとに、選んだ天体が重なる日を調べます。';
    next.append(p);return;
  }
  if(sheetState.initialShape){renderShapeDates(next,pairs,token);return;}
  let pending=Promise.resolve();
  for (const {record:r,body} of pairs) {
    const t = resolveTarget(r.target.key);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'list-item my-place-row';
    const strong = document.createElement('strong'); strong.textContent = `${r.target.name} × ${AstroNotesBodies.definition(body).name}`;
    const sub = document.createElement('span'); sub.className = 'tiny sub-line'; b.append(strong, sub); next.append(b);
    if (!t) { sub.textContent = 'この対象はいまの権限・一覧では使えません'; b.disabled = true; continue; }
    b.disabled = true;sub.textContent = '計算しています…';
    pending=pending.then(()=>{
      if(token!==sheetToken || !sheet.open || !sheetOwnerMatches())return;
      return opportunityOutsideOrbit({place,target:t,body,...matchOpts(t)}).then(outside=>{
      if (token !== sheetToken || !sheet.open || !sheetOwnerMatches()) return;
      if(outside){sub.textContent='天体の軌道がこの方角に届きません';return;}
      return nextFor(place, t, body, matchOpts(t)).then((row) => {
      if (token !== sheetToken || !sheet.open || !sheetOwnerMatches()) return;
      sub.textContent = row ? `${dayText(row.at)} ${sideName(body, row.side)} ${S.JstCal.hhmm(row.at)}` : '400日以内には重なりません';
      b.disabled = !row || (ctx === 'records' && !screenAllowed('framing'));
      if (ctx === 'records' && !screenAllowed('framing')) sub.textContent += '（構図の利用権限が必要です）';
      if(row)appendCandidateMoon(sub,body,row.at,place);
      b.onclick = () => {
        if(token!==sheetToken || !sheet.open || !sheetOwnerMatches() || !planningPairs([r],[body]).length)return;
        const current=statusOf(place.id,r.target.key);if(!current || current.id!==r.id || current.result==='hidden'){renderSheet();return;}
        if (ctx !== 'records') sheet.close();openWith(place, t, {...row,body}, ctx);
      };
      });}).catch(() => { if (token === sheetToken) sub.textContent = '計算できませんでした。もう一度探してください'; });
    });
  }
}
// A shape is searched spatially for each day. Keep matched coordinates, not its saved anchor.
function renderShapeDates(host,pairs,token){
 const state=sheetState,place=withShape(state.place),shape=place.shape;if(!shape)return;
 state.shapePages||=new Map();let queue=Promise.resolve();
 for(const {record,body}of pairs){
  const target=resolveTarget(record.target.key),opts=matchOpts(target);
  const key=JSON.stringify([auth?.loginId,place,record,target,body,opts,AstroNotesAtmosphere.dataKey()]);
  let page=state.shapePages.get(key);if(!page){const now=Date.now();page={origin:now,cursor:now,end:S.Cal.startOfDay(now)+400*DAY,rows:[],partial:null,cache:{},unconfirmed:[]};state.shapePages.set(key,page);}
  page.run=(page.run||0)+1;const run=page.run;page.loading=false;
  const current=()=>sheetState===state&&sheetOwnerMatches()&&sheet.open&&token===sheetToken&&page.run===run&&state.planningRequested&&planningPairs([record],[body]).length&&statusOf(place.id,record.target.key)?.id===record.id&&shapeKey(shapeFor(place))===shapeKey(shape);
  const section=document.createElement('section');section.className='shape-next-group';const heading=document.createElement('h3');heading.className='my-title';heading.textContent=record.target.name+' × '+AstroNotesBodies.definition(body).name;
  const results=document.createElement('div'),status=document.createElement('p');status.className='tiny';status.setAttribute('role','status');const more=document.createElement('button');more.type='button';more.className='chip';const skip=document.createElement('button');skip.type='button';
  skip.className='chip';section.append(heading,results,status,more,skip);host.append(section);
  function draw(){
   if(!current())return;
   void AstroNotesCandidatePicker.renderRecorded(results,page.rows,{target,body,...opts},{current,rowClass:'my-place-row',heading:r=>dayText(r.spatialWindow?.fromAt??r.event.at),decorate:(button,row)=>{
    Object.assign(button.dataset,{shapeCandidate:'',at:row.event.at,latitude:row.place.latitude,longitude:row.place.longitude});
    const title=button.querySelector('[data-candidate-place]');title.style.display='flex';title.style.gap='8px';
    appendCandidateMoon(title,body,row.event.at,row.place);
   },select:row=>{
    if(!current()||!AstroNotesShooting.shapeContains(shape,row.place))return;
    const point={...row.place,id:'shape-candidate:'+place.id+':'+row.place.latitude+','+row.place.longitude};delete point.shape;
    openWith(point,target,{...row.event,body,shapeType:shape.type},state.ctx);
   }}).catch(error=>{if(current()){status.textContent='候補の表示を完了できませんでした。再試行してください。';globalThis.AstroNotesErrors?.note('records.shape-date-rows',error);}});
   const last=page.cursor>page.origin?new Date(page.cursor-1+9*3600000).toISOString().slice(0,10).replaceAll('-','/'):'';
   status.textContent=!target?'この対象は構図に使えません。':page.outside?'天体の軌道がこの範囲から見た対象に届きません。':page.loading?'線上・範囲内を計算しています…':
    page.partial==='elevation'?'標高を取得できず、確認できていない位置があります。':page.partial==='invalid'?'線・範囲を編集して形を確認してください。':
    page.partial==='limit'?'広いため調べ切れていません。線・範囲を小さく分けて再試行してください。':page.partial?'候補を確認できませんでした。再試行してください。':(last?last+
   (page.unconfirmed.length?'まで探索（未確認日あり）。':'まで探索済み。'):'')+(!page.rows.length?'探索済みの期間では候補が見つかっていません。':'候補を押すと地図で位置を確認できます。');
   more.disabled=page.loading||!target||page.partial==='invalid';
   skip.hidden=!target||page.loading||!page.partial||page.partial==='invalid';
   skip.textContent='この日を未確認のまま次の日から探す';
   more.hidden=page.outside||page.cursor>=aimCandidateSearchEnd();
   more.textContent=page.loading?'計算中…':page.partial?'再試行':'さらに先の候補を探す';
  }
  async function search(){
   if(!current()||page.loading||!target)return;page.loading=true;page.partial=null;if(page.cursor>=page.end)page.end=aimCandidatePageEnd(page.cursor);draw();
   try{
    page.outside=await opportunityOutsideOrbit({place,target,body,...opts});
    if(!current()||page.outside)return;
    const result=await AstroNotesShapePlanner.search({target,body,...opts}, {place,record},{from:page.cursor,end:page.end,limit:4,cache:page.cache,isCurrent:current,align:AstroNotesAlign,isMountain:aimIsMountain,observerAt:(f,g)=>aimObserverAt(aimSavedFrom(f),g),elevationAt:candidateElevation,
    viewFor:(obs,p)=>aimShootingView(obs,p.target,p.body,p.partId,p.matchMode),ensure:b=>AstroNotesBodies.ensure(b),onProgress:p=>{if(current())status.textContent='線上・範囲内を確認中… '+dayText(p.day)+' ・ '+p.checked+'位置';}});
    if(!current()||result.cancelled)return;
    for(const row of result.rows){const i=page.rows.findIndex(r=>S.Cal.startOfDay(r.event.at)===S.Cal.startOfDay(row.event.at));if(i<0)page.rows.push(row);else if(row.event.at<page.rows[i].event.at)page.rows[i]=row;}page.rows.sort((a,b)=>a.event.at-b.event.at);
    page.cursor=result.searchedUntil;page.partial=result.partial;
   }catch{if(current())page.partial='calculation';}
   finally{if(current()){page.loading=false;page.started=true;draw();}}
  }
  skip.onclick=()=>{if(!current()||page.loading||!page.partial)return;page.unconfirmed.push(S.Cal.startOfDay(page.cursor));page.cursor=S.Cal.startOfDay(page.cursor)+DAY;page.partial=null;draw();queue=queue.catch(()=>{}).then(search);};more.onclick=()=>{queue=queue.catch(()=>{}).then(search);};
  draw();if(!page.started)queue=queue.catch(()=>{}).then(search);
 }
}
// 次に重なる日を押したら、その目標・日・地点で開く（構図ならその日の見え方、地図ならその時刻）
function openWith(place, t, row, ctx) {
  if(row?.body && !planningPairs([{result:'seen',target:{key:t.id}}],[row.body]).length)return;
  if (ctx === 'records') { void openFromRecords(place, t, row); return; }
  if (ctx === 'sky') {
    if(row?.body){el('skyMapBody').value=row.body;el('skyMapBody').dispatchEvent(new Event('change',{bubbles:true}));}
    SkyMapUI?.setTarget?.(t.id);
    if(row?.matchMode)SkyMapUI?.setAlignment?.(row.partId??null,row.matchMode==='overlap'?'center':row.limb||'center',row.matchMode);
    openInSky(place, row);
    return;
  }
  if(row?.body){aim.body=row.body;el('aimBody').value=row.body;}
  aimFillSelects();
  if (el('aimTarget').value !== t.id) { el('aimTarget').value = t.id; aim.partId = null; aim.partsTargetKey = null; el('aimPart').value = ''; }
  adoptOverlap(row);
  aimSetFrom(AstroNotesShooting.savedObserver(place), { keepMap: true });
  if (row) { aim.candPick = null; aim.spot = null; aim.wantSpot = null; aim.wantKey = null; aim.candSide = row.side; el('aimDate').value = new Date(S.Cal.startOfDay(row.at) + 9 * 3600000).toISOString().slice(0, 10);
  aim.plannerTransfer={at:row.at,body:aim.body,latitude:place.latitude,longitude:place.longitude,day:AstroNotesShooting.day(row.at)}; }
  aimApply();
}
// 新規の地点・形・対象は、最後の保存までお気に入りに追加しない。
function commitRecordDraft(current,isNew){
 const s=sheetState,err=el('myRecordError');
 try{
  const plan=prepareHeightRecord({owner:auth.loginId,favorites,observations:load(),shapes:shapeData(),place:current,isNew,initialTargets:s.initialTargets,targets:s.draftTargets,shape:s.draftShape,drafts:s.targetDrafts||[],cleanShape:AstroNotesShooting.cleanShape});
  AstroNotesLibrary.transaction(localStorage,plan.entries);favorites=plan.favorites;if(typeof RecordSync!=='undefined')RecordSync.kick();
  queueFavoriteChanges(plan.changedFavorites);
  s.place={...placeOf(current.id)};s.initialName=s.place.name;s.newPlace=false;s.targetDrafts=[];s.initialShape=s.draftShape;s.shapeBaseline=shapeKey(s.initialShape);s.initialTargets=s.draftTargets.map(targetData);s.baseline=targetSetKey(s.initialTargets);
  version++;candidateCache.clear();changed();aimFillSelects();SkyMapUI?.refreshTargets?.();
  err.hidden=true;sheet.close();return true;
 }catch(e){err.textContent=e.message||'保存できませんでした。入力は残しています';err.hidden=false;return false;}
}
function saveNewRecord(){
 if(!sheetOwnerMatches()||!draftPoint())return false;
 const s=sheetState,err=el('myRecordError'),fail=text=>{err.textContent=text;err.hidden=false;return false;};
 if(s.locationPending)return fail('地点名を確認しています。少し待ってから保存してください');
 const name=recordPlaceName(s);
 if(s.draftShape&&!AstroNotesShooting.cleanShape(s.draftShape))return fail('線・範囲を確認してください');
 const existing=placeNear(s.place);
 if(existing){
  const reuse=el('myRecordReuse');reuse.hidden=false;reuse.onclick=()=>{
   if(!sheetOwnerMatches()||sheetState!==s)return;
   const current=placeOf(existing.id);if(!current||!placeNear(s.place)||placeNear(s.place).id!==current.id)return fail('登録済みの地点が変更されました。開き直してください');
   const targets=s.draftTargets.map(t=>({...t})),shape=s.draftShape,drafts=s.targetDrafts||[];
   openPlace(current,s.ctx);sheetState.targetDrafts=drafts;sheetState.draftTargets=[...new Map([...sheetState.draftTargets,...targets].map(t=>[t.key,t])).values()];if(shape)sheetState.draftShape=shape;renderSheet();
  };
  return fail('同じ場所「'+existing.name+'」が登録されています。入力した形と対象を引き継いで編集できます');
 }
 el('myRecordReuse').hidden=true;
 const current={...s.place,id:'map:'+s.place.latitude.toFixed(5)+','+s.place.longitude.toFixed(5),name,locationScope:'point',terrain:null,phenomena:[],note:''};
 return commitRecordDraft(current,true);
}
function saveRecord() {
  if(!sheetOwnerMatches()){sheet?.close();return false;}
  const s=sheetState,err=el('myRecordError'),current=placeOf(s.place.id);if(s.ctx==='records'&&s.heightLoading){err.textContent='標高を取得しています。完了を待つか、値を入力してください';err.hidden=false;return false;}if(!applyRecordHeightDraft(true)||!applyRecordAlignments()){err.textContent='高さや重ね方を確認してください';
  err.hidden=false;return false;}
  if(!s.place.id)return saveNewRecord();
  const fail=text=>{err.textContent=text;err.hidden=false;return false;};
  if(!current)return fail('この撮影地点は登録から外されています');
  if(s.ctx==='records'?(RecordHeight.key(current)!==s.heightBaseline||RecordAlignment.key(current)!==s.alignmentBaseline||recordBodyKey(current)!==s.bodyBaseline):(current.latitude!==s.place.latitude||current.longitude!==s.place.longitude||
  (current.eyeHeightAGL??1.5)!==(s.place.eyeHeightAGL??1.5)))return fail('地点が変更されました。開き直してください');
  if(targetSetKey(savedTargets(s.place.id))!==s.baseline)return fail('別の画面で対象が変更されました。開き直してください');
  if(shapeKey(shapeFor(current))!==s.shapeBaseline)return fail('別の画面で場所の形が変わりました。開き直してください');
  if(s.locationPending)return fail('地点名を確認しています。少し待ってから保存してください');
 const name=recordPlaceName(s);
  const renamed=name!==s.initialName;
  if(renamed&&current.name!==s.initialName)return fail('別の画面で場所の名前が変更されました。開き直してください');
  return commitRecordDraft(s.ctx==='records'?{...current,...s.place,name}:renamed?{...current,name}:current,false);
}

// 観測地点（または地図の観測地点）から記録する。撮影ポイントでなければ、まず ☆ と同じ画面で登録する
function recordFor(point, targetKey, ctx) {
  const requestOwner=auth?.token,requestState=sheetState;
  if (!point || !requireLoginForFavorites()) return;
  const exact = placeNear(point);
  if (exact) { openPlace(exact, ctx, targetKey); return; }
  const near = placeNear(point, MERGE_KM);
  if (near && confirm(`近くの撮影地点「${near.name}」（${Math.round(AstroNotesTerrain.distanceKm(near.latitude, near.longitude, point.latitude, point.longitude) * 1000)}m）に記録しますか？\nキャンセルすると、この位置を新しい撮影地点として登録します。`)) { openPlace(near, ctx, targetKey); return; }
  openPlace({...point,id:null},ctx,targetKey);sheetState.newPlace=true;renderSheet();
}

function quickRecord(observer,target){
 if(!auth?.token||!toolAllowed('records'))return {ok:false,error:'撮影地点を保存するには、記録を利用できるアカウントでログインしてください'};
 const owner={token:auth.token,loginId:auth.loginId,generation:accessState.generation};
 try{
  const plan=prepareAlignedQuickRecord({owner:auth.loginId,favorites,observations:load(),shapes:shapeData(),observer,target,knownTargets:[...AstroNotesAlign.TARGETS.map(aimWithHeights),...aimFavTargets().map(aimFavTarget)],currentTargets:savedTargets,cleanShape:AstroNotesShooting.cleanShape});
  if(owner.token!==auth?.token||owner.loginId!==auth?.loginId||owner.generation!==accessState.generation||!toolAllowed('records'))throw Error('アカウントまたは利用権限が変わりました。開き直してください');
  if(!plan.already){AstroNotesLibrary.transaction(localStorage,plan.entries);favorites=plan.favorites;if(typeof RecordSync!=='undefined')RecordSync.kick();queueFavoriteChanges(plan.changedFavorites);version++;candidateCache.clear();changed();aimFillSelects();
  SkyMapUI?.refreshTargets?.();}
  return {ok:true,already:plan.already,placeId:plan.place.id};
 }catch(e){return {ok:false,error:e.message||'撮影地点を保存できませんでした'};}
}
function changed() {
 document.dispatchEvent(new Event('astronotes-records-change'));
  renderRecordsHub();
  skyKey = '';
  if (!el('aimView')?.hidden) renderAim();
  if (skySession && !el('skyMapView')?.hidden) { skyRender(skySession); SkyMapUI?.redraw?.(); }
}
// 別タブで記録した・同期でお気に入りが替わった
window.addEventListener('storage', (e) => { if (e.key === key() || e.key===shapesKey() || e.key === 'sorami.favorites') { version++; changed(); } });
// 同期で別の端末の記録・線や範囲が届いた（2026-10-21）
window.addEventListener('sorami:records-synced', () => { version++; changed(); });

