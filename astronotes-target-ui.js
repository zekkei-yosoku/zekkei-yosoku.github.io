/* Shared target selection/editor. Search moves its own map; editing never opens a place/favorite sheet. */
(function(root){
'use strict';
function mount(deps){
 const L=root.AstroNotesLibrary,d=document,by=id=>d.getElementById(id),make=(tag,props={})=>Object.assign(d.createElement(tag),props);
 const dialog=make('dialog',{id:'previewTargetDialog',className:'sheet preview-body-dialog'});dialog.setAttribute('aria-labelledby','previewTargetTitle');
 dialog.innerHTML=`<div class="sheet-head"><strong id="previewTargetTitle">対象を選ぶ</strong><span class="page-actions" data-target-head-actions><button type="button" class="chip" data-target-clear aria-label="選択を解除">解除</button>
<button type="button" class="chip" data-target-new><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg><span>対象を登録</span></button>\
</span>\
<button type="button" data-target-close>キャンセル</button></div><div class="sheet-body"><section data-target-list-panel><div class="target-selection-head" data-target-selection-head hidden><strong data-target-count role="status" aria-live="polite"></strong></div>\
<p class="tiny" data-target-selection-status role="status" hidden></p><input type="search" class="fav-in target-search" aria-label="対象を検索" placeholder="対象名・場所で検索"><div class="chips target-cat-chips" data-target-cats role="group" aria-label="カテゴリ"></div>\
<div class="target-select-tools" data-target-select-tools hidden><button type="button" class="chip target-select-all" data-target-all role="checkbox" aria-checked="false"><span class="target-select-check" aria-hidden="true"></span><span data-target-all-label>すべて選択</span></button>\
<button type="button" class="chip" data-target-none hidden>選択を解除</button></div><div class="preview-target-list"></div><p class="tiny" data-target-empty hidden>見つかりませんでした。</p><div class="target-selection-actions" data-target-selection-actions hidden>\
<button type="button" class="fav-btn primary" data-target-done>選択を適用</button></div></section><section data-target-editor hidden><div class="target-location-search"><input id="targetPlaceSearch" type="search" class="fav-in" placeholder="地名・緯度経度・地図のURL" aria-label="対象の場所を検索">\
<button type="button" class="chip" id="targetPlaceSearchGo">検索</button></div><div id="targetPlaceResults"></div><div class="mapwrap target-editor-map"><canvas id="targetEditorCanvas" aria-label="対象の位置を選ぶ地図"></canvas><div class="map-cross" aria-hidden="true">＋</div><div class="mapzoom">\
<button type="button" id="targetEditorIn" aria-label="拡大">＋</button><button type="button" id="targetEditorOut" aria-label="縮小">−</button></div></div>\
<div class="target-plateau" data-target-plateau hidden><p class="tiny">PLATEAUの建物（地図の＋の近く）。選ぶと形・位置・高さを使います</p><div data-target-plateau-list></div>\
<p class="tiny" data-target-osm-credit hidden><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">建物名 © OpenStreetMap contributors</a></p>\
</div><label>名前<input type="text" class="fav-in" data-target-name maxlength="200" placeholder="対象の名前"></label><label>地上からの高さ（m）<input type="number" class="fav-in" data-target-height min="0" max="1000" step="any" value="0"></label><label>カテゴリ<select class="fav-in" data-target-category></select>\
</label><label data-target-category-new-row hidden>新しいカテゴリの名前<input type="text" class="fav-in" data-target-category-new maxlength="20" placeholder="例：橋、神社、灯台"></label><p class="tiny" data-target-coordinate></p><p class="warn" data-target-error role="status" hidden></p>\
<div data-target-duplicates hidden></div><div class="my-actions"><button type="button" class="chip" data-target-back>対象一覧に戻る</button><button type="button" class="fav-btn primary" data-target-add>対象を登録</button></div></section><section data-target-cat-panel data-no-dirty hidden>\
<p class="tiny">山・建物は最初からあるカテゴリです。自分で作ったカテゴリは名前を変えたり削除したりできます（削除すると、中の対象はカテゴリなしになります）。</p><div data-target-cat-list></div><div class="target-location-search"><input type="text" class="fav-in" data-target-cat-new maxlength="20" placeholder="新しいカテゴリの名前" aria-label="新しいカテゴリの名前">\
<button type="button" class="chip" data-target-cat-add>追加</button></div><p class="warn" data-target-cat-error role="status" hidden></p><div class="my-actions"><button type="button" class="fav-btn primary" data-target-cat-done>完了</button></div></section></div>`;
 d.body.append(dialog);
 let managementHost=null;
 const q=s=>dialog.querySelector(s)||managementHost?.querySelector(s),list=q('.preview-target-list'),search=q('.target-search'),editor=q('[data-target-editor]'),panel=q('[data-target-list-panel]');
 const addButton=q('[data-target-new]'),panelHome=panel.parentNode,addButtonHome=addButton.parentNode;
 const request=L.gate();let state=null,map=null,categoryEditing=null;
 // カテゴリ（2026-10-21 ユーザー「対象は建物なのか山なのかカテゴリ分けできたらいい」「ユーザーがカテゴリ作れてカスタマイズできたら」）。
 // '' はすべて、'__none' はカテゴリなし。中身は画面側（deps.categoryOf / categoryList / editCategory）が持つ
 let catFilter='';const NONE='__none',hasCats=()=>typeof deps.categoryList==='function';
 const catOf=t=>(hasCats()&&deps.categoryOf(t))||'';
 const valid=s=>!!s&&state===s&&s.owner===deps.owner()&&(s.options.manage?s.options.canManage():dialog.open);
 const targets=()=>{const rows=state?.options.getTargets?.()||deps.targets();const extra=(state?.drafts||[]).map(x=>L.targetFromFavorite(x.entry));return [...new Map([...rows,...extra].filter(t=>t.id!=='custom'||state?.options.keepCustom).map(t=>[t.id||t.key,t])).values()];};
 const targetKey=t=>t.key||t.id;
 const selected=()=>new Set((state?.selected||[]).map(targetKey));
 const describe=t=>state?.drafts.some(x=>'fav:'+x.entry.id===t.id)?'未保存 ・ '+t.latitude.toFixed(5)+', '+t.longitude.toFixed(5):deps.describe(t);
 function close(){request.cancel();dialog.close();}
 function choose(t){
  const s=state;if(!valid(s))return;
  if(s.options.multiple){const key=targetKey(t),at=s.selected.findIndex(x=>targetKey(x)===key);if(at>=0)s.selected.splice(at,1);else s.selected.push(t);syncSelection(s);return;}
  deps.select(s.source,targetKey(t));close();
 }
 // 選択のたびに一覧を作り直すと、続けて押した指の下の行が消えて押した分が抜ける。印だけ替える。
 function syncSelection(s){
  const checked=selected(),shown=s.shown||[],selectedShown=shown.filter(t=>checked.has(targetKey(t))).length,all=shown.length>0&&selectedShown===shown.length,master=q('[data-target-all]');
  q('[data-target-count]').textContent=s.selected.length+'件を選択中';
  master.setAttribute('aria-checked',all?'true':selectedShown?'mixed':'false');master.querySelector('.target-select-check').textContent=all?'✓':selectedShown?'−':'';
  q('[data-target-none]').hidden=!s.selected.length;
  for(const button of list.querySelectorAll('[data-target-key]'))button.setAttribute('aria-checked',String(checked.has(button.dataset.targetKey)));
 }
 function render(){
  if(!state)return;const s=state,filter=L.nameKey(search.value),focusKey=d.activeElement?.dataset.targetKey,available=targets();let removed=0;
  if(s.options.multiple){const catalog=new Map(available.map(t=>[targetKey(t),t])),keys=[...new Set(s.selected.map(targetKey))];s.selected=keys.map(k=>catalog.get(k)).filter(Boolean);removed=keys.length-s.selected.length;if(removed)s.selectionNotice='一覧からなくなった'+removed+'件の選択を解除しました。';}
  const checked=selected();list.replaceChildren();let count=0;
  const usable=available.filter(t=>s.options.manage?!!t.favId:s.options.multiple||[...s.source.options].some(o=>o.value===t.id&&!o.disabled));
  renderCats(usable);
  const shown=usable.filter(t=>L.nameKey(t.name+' '+describe(t)).includes(filter)&&(!catFilter||(catFilter===NONE?!catOf(t):catOf(t)===catFilter)));
  s.shown=shown;
  const multiple=!!s.options.multiple;
  q('[data-target-selection-head]').hidden=q('[data-target-select-tools]').hidden=q('[data-target-selection-actions]').hidden=!multiple;
  q('[data-target-count]').textContent=s.selected.length+'件を選択中';q('[data-target-selection-status]').textContent=s.selectionNotice||'';q('[data-target-selection-status]').hidden=!multiple||!s.selectionNotice;
  const selectedShown=shown.filter(t=>checked.has(targetKey(t))).length,all=shown.length>0&&selectedShown===shown.length,master=q('[data-target-all]');
  master.setAttribute('aria-checked',all?'true':selectedShown?'mixed':'false');master.disabled=!shown.length;
  master.querySelector('.target-select-check').textContent=all?'✓':selectedShown?'−':'';
  q('[data-target-all-label]').textContent=filter||catFilter?'表示中をすべて選択':'すべて選択';
  q('[data-target-none]').hidden=!s.selected.length;
  // すべてのときはカテゴリごとに分けて並べる（カテゴリの順、最後にカテゴリなし）
  const order=hasCats()?[...deps.categoryList(),'']:[''],groups=order.map(c=>[c,shown.filter(t=>catOf(t)===c)]).filter(([,rows])=>rows.length);
  for(const [cat,rows] of groups){
   if(hasCats()&&!catFilter&&groups.length>1)list.append(make('h3',{className:'target-cat-head',textContent:cat||'カテゴリなし'}));
   for(const t of rows){
   count++;const row=make('div',{className:'target-choice-row'});
   const sub=make('span',{className:'tiny sub-line',textContent:describe(t)});
   if(s.options.manage){
    const label=make('div',{className:'target-choice-label'});
    label.append(make('strong',{textContent:t.name}),sub);row.append(label);
   }else{
    const button=make('button',{type:'button',className:'preview-body-choice',textContent:t.name});
    button.dataset.targetKey=targetKey(t);button.setAttribute('aria-pressed',String(s.options.multiple?checked.has(targetKey(t)):s.source.value===t.id));
    if(s.options.multiple){button.removeAttribute('aria-pressed');button.setAttribute('role','checkbox');button.setAttribute('aria-checked',String(checked.has(targetKey(t))));}
    button.append(sub);button.onclick=()=>choose(t);row.append(button);
   }
   if(t.favId){
    const edit=make('button',{type:'button',className:'chip',textContent:'編集'});
    edit.dataset.targetEdit=targetKey(t);edit.setAttribute('aria-label',t.name+'を編集');edit.onclick=()=>openEditor(t);row.append(edit);
   }
   list.append(row);
   }
  }
  const empty=q('[data-target-empty]');
  empty.hidden=count>0;
  empty.textContent=s.options.manage&&!available.some(t=>t.favId)?'登録した対象はまだありません。最初から選べる対象は、登録しなくても使えます。一覧に無い建物や山をここに追加します。':'見つかりませんでした。';
  q('[data-target-done]').hidden=!s.options.multiple;
  q('[data-target-clear]').hidden=s.options.manage||s.options.multiple||![...s.source.options].some(o=>o.value==='');
  q('[data-target-done]').textContent=s.options.doneLabel||'選択を適用';
  if(focusKey){const button=[...list.querySelectorAll('[data-target-key]')].find(b=>b.dataset.targetKey===focusKey);(button||(s.options.multiple&&!q('[data-target-all]').disabled?q('[data-target-all]'):search)).focus({preventScroll:true});}
  return removed;
 }
 /// カテゴリの切り替え: すべて／中身のあるカテゴリと自分で作ったカテゴリ／カテゴリなし（中身があるとき）／カテゴリを編集
 function renderCats(rows){
  const host=q('[data-target-cats]');host.hidden=!hasCats();if(!hasCats())return;
  const used=new Set(rows.map(catOf));
  const chips=[['','すべて'],...deps.categoryList().filter(c=>used.has(c)||deps.isUserCategory(c)).map(c=>[c,c]),...(used.has('')?[[NONE,'カテゴリなし']]:[])];
  if(!chips.some(([v])=>v===catFilter))catFilter='';
  host.replaceChildren(...chips.map(([v,label])=>{const b=make('button',{type:'button',className:'chip',textContent:label});b.setAttribute('aria-pressed',String(v===catFilter));b.onclick=()=>{catFilter=v;render();};return b;}));
  const edit=make('button',{type:'button',className:'chip target-cat-edit',textContent:'カテゴリを編集'});edit.onclick=openCats;host.append(edit);
 }
 /// 対象の編集画面のカテゴリ: カテゴリなし／一覧／＋ 新しいカテゴリ
 function fillCategory(current){
  const sel=q('[data-target-category]'),row=q('[data-target-category-new-row]');sel.closest('label').hidden=!hasCats();row.hidden=true;q('[data-target-category-new]').value='';if(!hasCats())return;
  sel.replaceChildren(make('option',{value:'',textContent:'カテゴリなし'}),...deps.categoryList().map(c=>make('option',{value:c,textContent:c})),make('option',{value:'__new',textContent:'＋ 新しいカテゴリ'}));
  sel.value=current&&deps.categoryList().includes(current)?current:'';
  sel.onchange=()=>{row.hidden=sel.value!=='__new';if(!row.hidden)q('[data-target-category-new]').focus();};
 }
 /// 編集画面で選んだカテゴリ。新しいカテゴリは名前を確かめて作る。null は名前の誤り
 function readCategory(){
  if(!hasCats())return '';const sel=q('[data-target-category]');if(sel.value!=='__new')return sel.value;
  const name=q('[data-target-category-new]').value.trim();if(!name||name.length>20)return null;
  if(!deps.categoryList().includes(name))deps.editCategory('add',name);return name;
 }
 /// カテゴリを編集する面（同じページの中で切り替える）
 function openCats(){
  const s=state;if(!valid(s))return;request.cancel();panel.hidden=true;editor.hidden=true;q('[data-target-cat-panel]').hidden=false;q('[data-target-head-actions]').hidden=true;
  q('#previewTargetTitle').textContent='カテゴリを編集';q('[data-target-cat-error]').hidden=true;q('[data-target-cat-new]').value='';renderCatList();
  if(s.options.manage){panel.hidden=false;s.focus=()=>q('.target-cat-edit');deps.show(dialog);}
 }
 function catFail(text){const e=q('[data-target-cat-error]');e.textContent=text;e.hidden=!text;}
 function catNameOk(name,except){if(!name)return catFail('名前を入れてください'),false;if(name.length>20)return catFail('名前は20文字までです'),false;if(name!==except&&deps.categoryList().includes(name))return catFail('同じ名前のカテゴリがあります'),false;catFail('');return true;}
 function discardCategoryEdit(){
  const editing=categoryEditing;if(!editing)return true;
  if(editing.input.value!==editing.name&&!confirm('保存していないカテゴリ名の変更を破棄しますか？'))return false;
  editing.row.replaceChildren(...editing.original);categoryEditing=null;catFail('');syncDirty();return true;
 }
 function renderCatList(){
  categoryEditing=null;const host=q('[data-target-cat-list]');host.replaceChildren();
  for(const c of deps.categoryList()){
   const row=make('div',{className:'target-choice-row target-cat-row'}),label=make('span',{className:'target-cat-name',textContent:c});row.append(label);
   if(!deps.isUserCategory(c)){row.append(make('span',{className:'tiny',textContent:'最初からある'}));host.append(row);continue;}
   const rename=make('button',{type:'button',className:'chip',textContent:'名前を変える'}),del=make('button',{type:'button',className:'chip',textContent:'削除'});
   rename.onclick=()=>{if(!discardCategoryEdit())return;const original=[...row.childNodes],input=make('input',{type:'text',className:'fav-in',value:c,maxLength:20});input.setAttribute('aria-label',c+'の新しい名前');
   const ok=make('button',{type:'button',className:'chip',textContent:'保存'}),cancel=make('button',{type:'button',className:'chip',textContent:'キャンセル'});
    categoryEditing={name:c,input,row,original};input.oninput=syncDirty;cancel.onclick=()=>{categoryEditing=null;catFail('');renderCatList();};
    ok.onclick=()=>{const name=input.value.trim();if(name===c){renderCatList();return;}if(!catNameOk(name,c))return;deps.editCategory('rename',c,name);if(catFilter===c)catFilter=name;renderCatList();};
    row.replaceChildren(input,ok,cancel);input.focus();};
   del.onclick=()=>{if(!discardCategoryEdit())return;if(!confirm('「'+c+'」を削除しますか？中の対象はカテゴリなしになります。'))return;deps.editCategory('remove',c);if(catFilter===c)catFilter='';renderCatList();};
   row.append(rename,del);host.append(row);
  }
  syncDirty();
 }
 function editorSignature(){return JSON.stringify([q('[data-target-name]').value,q('[data-target-height]').value,q('[data-target-category]').value,q('[data-target-category]').value==='__new'?q('[data-target-category-new]').value:'',map?.center()]);}
 function editorChanged(){return !!state&&!editor.hidden&&state.editorBaseline!=null&&editorSignature()!==state.editorBaseline;}
 function categoryChanged(){return !!categoryEditing&&categoryEditing.input.value!==categoryEditing.name||!q('[data-target-cat-panel]').hidden&&q('[data-target-cat-new]').value!=='';}
 function syncDirty(){if(!state)return;const dirty=editorChanged()||categoryChanged()||JSON.stringify(state.drafts)!==state.draftBaseline;if(dirty)dialog.dataset.dirty='1';else delete dialog.dataset.dirty;}
 function listMode(){
 request.cancel();
 editor.hidden=true;
 state.editorBaseline=null;
 q('[data-target-cat-panel]').hidden=true;
 panel.hidden=false;
 q('[data-target-head-actions]').hidden=false;
 q('#previewTargetTitle').textContent=state?.options.title||'対象を選ぶ';
 render();
 syncDirty();
 if(state.options.manage)close();}
 function leaveEditor(){if(editorChanged()&&!confirm('入力した内容を破棄しますか？'))return;listMode();if(!state.options.manage)addButton.focus({preventScroll:true});}
 const editButton=key=>[...list.querySelectorAll('[data-target-edit]')].find(button=>button.dataset.targetEdit===key)||addButton;
 function move(p){
  const s=state;if(!valid(s)||!p||!L.point(p))return;
  request.cancel();s.searchPoint=p;map.setView(p.latitude,p.longitude,p.zoom??16);
  const input=q('[data-target-name]');if(!input.value.trim()||input.dataset.auto==='true'){input.value=p.name||'';input.dataset.auto='true';}
  const h=p.targetHeightM??p.structureM;if(L.height(h))q('[data-target-height]').value=String(h);
  q('[data-target-coordinate]').textContent=p.latitude.toFixed(5)+', '+p.longitude.toFixed(5);syncDirty();
 }
 let plateauTimer=0,plateauPoint='',plateauSeq=AstroNotesLibrary.gate();
 function plateauNear(){
  const c=map?.center(),s=state,api=globalThis.AstroNotesPlateauShapes;
  if(!api||editor.hidden||!dialog.open||!valid(s)||!c||!L.point(c))return;
  const key=c.latitude+','+c.longitude;
  if(key===plateauPoint)return;
  plateauPoint=key;clearTimeout(plateauTimer);
  const seq=plateauSeq.next();
  plateauTimer=setTimeout(async()=>{
   const box=q('[data-target-plateau]'),host=q('[data-target-plateau-list]'),credit=q('[data-target-osm-credit]');
   const current=()=>plateauSeq.current(seq)&&dialog.open&&!editor.hidden&&valid(s);
   let list=[];try{list=await api.near(c.latitude,c.longitude,{radiusM:250,limit:16});}catch{/* The editor still accepts any point. */}
   if(!current())return;
   const visible=list.slice(0,6),buttons=new Map();
   let names=new Map();
   const nameOf=b=>b.name||names.get(b.id)||'';
   const updateName=(button,b)=>{button.textContent=(nameOf(b)||'名前のない建物')+' ・ 高さ'+Math.round(b.heightM)+'m'+(b.distanceM?' ・ '+b.distanceM+'m先':'');};
   const row=b=>{
    const button=d.createElement('button');button.type='button';button.className='list-item';button.dataset.plateauBuilding=b.id;
    buttons.set(b.id,button);updateName(button,b);
    button.onclick=()=>{if(current())move({latitude:b.latitude,longitude:b.longitude,name:nameOf(b),targetHeightM:Math.round(b.heightM*10)/10,zoom:18,plateauId:b.id});};return button;
   };
   host.replaceChildren(...visible.map(row));box.hidden=!visible.length;credit.hidden=true;
   if(!visible.some(b=>!b.name)||!api.namesFor)return;
   try{
    names=await api.namesFor(list.filter(b=>!b.name).map(b=>b.id));
    if(!current())return;
    let complemented=false;
    for(const b of visible){if(names.has(b.id)){updateName(buttons.get(b.id),b);complemented=true;}}
    // Keep the distance-ordered rows and offer one more labelled building in the same search radius.
    const extra=complemented?null:list.slice(visible.length).find(b=>names.has(b.id));
    if(extra)host.append(row(extra));
    credit.hidden=!complemented&&!extra;
    const selected=s.searchPoint,input=q('[data-target-name]'),name=names.get(selected?.plateauId);
    if(name&&L.distance(c,selected)<1&&input.dataset.auto==='true'&&!input.value.trim()){input.value=name;syncDirty();}
   }catch{/* A missing supplement leaves the original rows usable. */}
  },350);
 }
 function openEditor(target=null){
  const s=state;if(!valid(s))return;request.cancel();s.editing=target;s.editorBaseline=null;
  s.editingFavorite=s.options.manage&&target?JSON.stringify(deps.favorite(target.favId)):null;
  s.searchPoint=target?deps.favorite(target.favId)||{...target,elevation:target.groundM}:null;q('[data-target-name]').value=target?.name||'';q('[data-target-name]').dataset.auto='true';
  q('[data-target-height]').value=String(target?((s.drafts.find(x=>x.entry.id===target.favId)?.entry||deps.favorite(target.favId))?.targetHeightM??Math.max(0,(target.parts?.[0]?.m??0)-(target.groundM??0))):0);
  plateauPoint='';plateauSeq.cancel();q('[data-target-plateau]').hidden=true;
  by('targetPlaceSearch').value='';by('targetPlaceResults').replaceChildren();q('[data-target-error]').hidden=true;q('[data-target-duplicates]').hidden=true;
  fillCategory(target?catOf(target):catFilter&&catFilter!==NONE?catFilter:'');
  panel.hidden=true;editor.hidden=false;q('[data-target-head-actions]').hidden=true;q('#previewTargetTitle').textContent=target?'対象を編集':'対象を登録';q('[data-target-add]').textContent=target?(s.options.manage?'変更を保存':'変更を適用'):'対象を登録';
  if(!map){map=deps.createMap({canvas:'targetEditorCanvas',zoomIn:'targetEditorIn',zoomOut:'targetEditorOut'});map.onPick(p=>{if(valid(state)){request.cancel();map.setCenter(p.latitude,p.longitude);}});
   map.onMove?.(()=>{request.cancel();syncDirty();plateauNear();});
   deps.wireSearch('targetPlaceSearch','targetPlaceResults',move,move,{near:()=>map.center(),isCurrent:()=>valid(state)&&!editor.hidden});
  }
  if(s.options.manage){panel.hidden=false;s.focus=target?()=>editButton(targetKey(target)):addButton;deps.show(dialog);}
  by('targetPlaceSearch').dispatchEvent(new Event('input'));
  const center=s.searchPoint||deps.center(s.source);map.open(L.point(center)?center:{latitude:35.68,longitude:139.76},16);s.editorBaseline=editorSignature();plateauNear();syncDirty();dialog.querySelector('.sheet-body').scrollTop=0;
 }
 function useTarget(t){
  const s=state;if(!valid(s))return;
  if(s.options.multiple){if(s.editing)s.selected=s.selected.filter(x=>targetKey(x)!==s.editing.id);if(!selected().has(targetKey(t)))s.selected.push(t);listMode();}else choose(t);
 }
 function duplicates(name,exclude,proceed){
  const matches=L.matchingNames(targets(),name,exclude);if(!matches.length)return false;
  const host=q('[data-target-duplicates]');host.replaceChildren();host.hidden=false;host.append(make('p',{className:'tiny',textContent:'同じ名前の対象があります。場所を確認してください。'}));
  for(const t of matches){
   const label=t.name+' ・ '+describe(t);
   if(state.options.manage){host.append(make('p',{className:'tiny',textContent:label}));continue;}
   const b=make('button',{type:'button',className:'list-item',textContent:label+' ・ この対象を使う'});b.onclick=()=>{const s=state;if(!valid(s))return;useTarget(t);};host.append(b);
  }
  const b=make('button',{type:'button',className:'chip',textContent:'別の対象として登録'});b.onclick=proceed;host.append(b);return true;
 }
 async function submit(approved=null){
  const s=state;if(!valid(s)||!dialog.open)return;const name=q('[data-target-name]').value.trim(),heightM=Number(q('[data-target-height]').value),p=map.center(),signature=JSON.stringify([name,heightM,p,s.editing?.id]);
  const error=q('[data-target-error]'),fail=text=>{error.textContent=text;error.hidden=false;};error.hidden=true;
  if(!name||!q('[data-target-height]').value.trim()||!L.height(heightM))return fail('名前と、地上からの高さ（0〜1000m）を確認してください');
  if(hasCats()&&q('[data-target-category]').value==='__new'){const n=q('[data-target-category-new]').value.trim();if(!n||n.length>20)return fail('新しいカテゴリの名前を入れてください（20文字まで）');}
  const existing=L.nearby(targets().filter(t=>t.id!==s.editing?.id),p);
  if(existing){
   if(s.options.manage)return fail('この近くに「'+existing.name+'」が登録されています');
   useTarget(existing);return;
  }
  if(approved!==signature&&duplicates(name,s.editing?.id,()=>submit(signature)))return;
  const ticket=request.next();q('[data-target-add]').disabled=true;
  try{
   const ground=s.searchPoint&&L.distance(s.searchPoint,p)<1&&Number.isFinite(s.searchPoint.elevation)?s.searchPoint.elevation:await deps.elevation(p.latitude,p.longitude);
   if(!valid(s)||!request.current(ticket))return;
   if(!Number.isFinite(ground))throw Error('標高を取得できませんでした。もう一度お試しください');
   // 住所: 検索で選んだ場所ならその住所、地図で置いただけなら近くの住所を引く（取れなければ空。一覧では座標になる）
   let subtitle=s.searchPoint&&L.distance(s.searchPoint,p)<1?s.searchPoint.subtitle||'':'';
   if(!subtitle&&deps.address){try{subtitle=await deps.address(p)||'';}catch{subtitle='';}if(!valid(s)||!request.current(ticket))return;}
   if(s.editingFavorite!==null&&JSON.stringify(deps.favorite(s.editing.favId))!==s.editingFavorite)
    return fail('対象が別の操作で変更されました。対象一覧から開き直してください');
   const previous=s.drafts.find(x=>x.entry.id===s.editing?.favId),draft=L.targetDraft({...p,elevation:ground,subtitle},{name,heightM,favorites:deps.favorites(),id:s.editing?.favId});
   if(previous)draft.baseline=previous.baseline;
   const category=readCategory();draft.entry.targetCategory=category||null;
   if(s.options.multiple){s.drafts=s.drafts.filter(x=>x.entry.id!==draft.entry.id);s.drafts.push(draft);const target=L.targetFromFavorite(draft.entry);s.selected=s.selected.filter(x=>targetKey(x)!==target.id);s.selected.push(target);listMode();}
   else{
    deps.persist(draft);deps.refresh();
    if(s.options.manage){
     search.value='';catFilter='';
     s.focus=()=>editButton('fav:'+draft.entry.id);
     listMode();
    }else{deps.select(s.source,'fav:'+draft.entry.id);close();}
   }
  }catch(e){if(valid(s)&&request.current(ticket))fail(e.message||'対象を保存できませんでした');}
  finally{q('[data-target-add]').disabled=false;}
 }
 q('[data-target-all]').onclick=()=>{const s=state;if(!valid(s))return;const keys=new Set((s.shown||[]).map(targetKey)),checked=selected(),all=keys.size>0&&[...keys].every(k=>checked.has(k));if(all)s.selected=s.selected.filter(t=>!keys.has(targetKey(t)));
 else s.selected=[...new Map([...s.selected,...s.shown].map(t=>[targetKey(t),t])).values()];render();q('[data-target-all]').focus({preventScroll:true});};
 q('[data-target-none]').onclick=()=>{if(!valid(state))return;state.selected=[];render();q('[data-target-all]').focus({preventScroll:true});};
 editor.addEventListener('input',syncDirty);editor.addEventListener('change',syncDirty);
 search.oninput=render;q('[data-target-new]').onclick=()=>openEditor();q('[data-target-back]').onclick=leaveEditor;q('[data-target-add]').onclick=()=>submit();q('[data-target-name]').oninput=e=>{e.target.dataset.auto='false';q('[data-target-duplicates]').hidden=true;};
 q('[data-target-close]').onclick=close;
 q('[data-target-cat-done]').onclick=()=>{if(categoryChanged()&&!confirm('保存していないカテゴリの変更を破棄しますか？'))return;categoryEditing=null;q('[data-target-cat-new]').value='';listMode();};
 q('[data-target-cat-new]').oninput=syncDirty;
 q('[data-target-cat-add]').onclick=()=>{if(!discardCategoryEdit())return;const input=q('[data-target-cat-new]'),name=input.value.trim();if(!catNameOk(name))return;deps.editCategory('add',name);input.value='';renderCatList();};
 q('[data-target-clear]').onclick=()=>{if(valid(state)){deps.select(state.source,'');close();}};
 q('[data-target-done]').onclick=()=>{const s=state;if(!valid(s)||render())return;const chosen=selected();s.options.onDone?.(s.selected,s.drafts.filter(x=>chosen.has('fav:'+x.entry.id)));close();};
 dialog.addEventListener('close',()=>{
  request.cancel();if(dialog.open)return;
  const focus=state?.focus;
  categoryEditing=null;q('[data-target-cat-new]').value='';
  if(state?.options.manage){
   editor.hidden=true;q('[data-target-cat-panel]').hidden=true;state.editorBaseline=null;panel.hidden=false;
   if(valid(state))render();syncDirty();
  }else state=null;
  const opener=typeof focus==='function'?focus():focus;
  (opener?.isConnected?opener:managementHost&&addButton)?.focus({preventScroll:true});
 });
 function manage(host,canManage){
  if(managementHost&&(host!==managementHost||state?.owner!==deps.owner())){
   if(dialog.open)close();
   panelHome.prepend(panel);addButtonHome.append(addButton);managementHost.replaceChildren();managementHost=null;state=null;
  }
  if(!host||dialog.open)return;
  if(!managementHost){
   managementHost=host;
   const getTargets=()=>[...deps.targets(),...deps.favorites().filter(f=>Number.isFinite(f.targetHeightM)).map(L.targetFromFavorite)];
   state={owner:deps.owner(),options:{manage:true,canManage,getTargets},selected:[],drafts:[],draftBaseline:'[]',editorBaseline:null};
   search.value='';catFilter='';editor.hidden=true;q('[data-target-cat-panel]').hidden=true;panel.hidden=false;
   const actions=make('div',{className:'my-head'});actions.append(addButton);host.replaceChildren(actions,panel);
  }
  if(valid(state))render();
 }
 const open=(source,onNew,focus,options={})=>{manage(null);categoryEditing=null;state={source,focus,owner:deps.owner(),options,selected:[...(options.selected||[])],drafts:[...(options.drafts||[])],draftBaseline:JSON.stringify(options.drafts||[]),editorBaseline:null};search.value='';catFilter='';
 editor.hidden=true;q('[data-target-cat-panel]').hidden=true;q('[data-target-head-actions]').hidden=false;q('#previewTargetTitle').textContent=state?.options.title||'対象を選ぶ';panel.hidden=false;render();deps.show(dialog);};
 const style=make('style',{textContent:('#previewTargetDialog .preview-body-choice{touch-action:manipulation}#previewTargetDialog .preview-body-choice[aria-checked=true]{margin:-1px;border:2px solid var(--bg);background-clip:padding-box}#previewTargetDialog .target-selection-head{position:sticky;'+
 'top:-12px;z-index:3;min-height:44px;display:flex;align-items:center;padding:6px 0;background:var(--bg);font-size:15px}'+
 '#previewTargetDialog .target-select-tools [hidden],#previewTargetDialog .target-selection-head[hidden],#previewTargetDialog .target-select-tools[hidden],#previewTargetDialog .target-selection-actions[hidden]{display:none}#previewTargetDialog .target-select-tools{display:flex;align-items:center;'+
 'justify-content:space-between;gap:12px;min-height:48px;padding-inline:12px;margin:4px 0 8px;border-bottom:1px solid var(--line)}#previewTargetDialog .target-select-tools button{display:inline-flex;gap:12px;align-items:center;padding:0;background:transparent;min-height:44px}'+
 '#previewTargetDialog [data-target-none]{font-size:13px;color:var(--accent)}#previewTargetDialog .target-select-check{display:grid;place-items:center;width:20px;height:20px;border:1.8px solid currentColor;border-radius:4px;box-sizing:border-box;font-size:18px;line-height:1;flex:none}'+
 '#previewTargetDialog .target-selection-actions{position:sticky;bottom:-16px;z-index:2;padding:12px 0 max(16px,env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--line);margin-top:12px}#previewTargetDialog [data-target-done]{width:100%}'+
 '#previewTargetDialog .preview-body-choice[role=checkbox]{scroll-margin-block:64px 100px}.target-cat-chips{display:flex;gap:6px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;margin:8px 0 4px}.target-cat-chips::-webkit-scrollbar{display:none}'+
 '#previewTargetDialog.as-page > .sheet-head:has([data-target-head-actions]:not([hidden])){grid-template-columns:minmax(max-content,1fr) minmax(0,auto) minmax(max-content,1fr)}'+
 '#previewTargetDialog .sheet-head strong{overflow-wrap:anywhere}'+
 '#previewTargetDialog .target-choice-label{flex:1;min-width:0;padding:10px;overflow-wrap:anywhere}'+
 '#previewTargetDialog [data-target-new]{display:inline-flex;flex:none;align-items:center;gap:4px;min-height:44px;padding:0 10px;font-weight:700;white-space:nowrap}'+
 '@media(max-width:360px){'+
 '#previewTargetDialog.as-page > .sheet-head:has([data-target-clear]:not([hidden])){column-gap:2px}'+
 '#previewTargetDialog .page-actions:has([data-target-clear]:not([hidden])){gap:4px}'+
 '#previewTargetDialog .sheet-head:has([data-target-clear]:not([hidden])) .page-back{padding-right:4px}'+
 '#previewTargetDialog .page-actions [data-target-clear]{min-width:44px;padding:0 6px}'+
 '#previewTargetDialog .page-actions:has([data-target-clear]:not([hidden])) [data-target-new]{padding:0 6px}}'+
 '#previewTargetDialog .target-cat-chips .chip{min-height:36px}#previewTargetDialog .target-cat-chips .chip[aria-pressed=true]{background:var(--accent);color:var(--on-accent)}.target-cat-chips .chip{flex:none}.target-cat-head{margin:14px 0 6px;font-size:.81rem;color:var(--secondary)}'+
 '.target-cat-row{min-height:52px;border-bottom:1px solid var(--line)}.target-cat-row .target-cat-name{flex:1;min-width:0;font-weight:700}.target-cat-row input{flex:1;min-width:0}.target-choice-row{display:flex;gap:8px;align-items:center}.target-choice-row>.preview-body-choice{flex:1;min-width:0;'+
 'text-align:left}.target-choice-row>.chip{min-height:44px}.target-location-search{display:flex;gap:8px}.target-location-search input{min-width:0;flex:1}#previewTargetDialog [data-target-editor] label{display:block;margin:12px 0}#previewTargetDialog [data-target-editor] input{font-size:16px;'+
 'width:100%}#previewTargetDialog .mapwrap{position:relative;overflow:hidden;border-radius:12px;margin:12px 0}#targetEditorCanvas{width:100%;height:260px;display:block;touch-action:none}#previewTargetDialog .map-cross{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);'+
 'pointer-events:none;font-size:24px;text-shadow:0 1px 3px #fff;color:#111}#previewTargetDialog .mapzoom{position:absolute;right:8px;top:8px;display:grid;gap:5px}#previewTargetDialog button{min-height:44px}#previewTargetDialog .my-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}'+
 '#previewTargetDialog [data-target-editor][hidden],#previewTargetDialog [data-target-list-panel][hidden]{display:none}')});
 d.head.append(style);
 const refresh=()=>{if(valid(state))render();};root.addEventListener?.('sorami:records-synced',refresh);
 return {open,manage,refresh,edit(source,target,focus){open(source,null,focus);openEditor(target);},authChanged(){if(state?.options.manage&&!valid(state))manage(null);else if(state&&dialog.open&&!valid(state))close();}};
}
root.AstroNotesTargetUI={mount};
})(globalThis);

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotesLibrary!=='undefined')globalThis.SoramiLibrary=AstroNotesLibrary;if(typeof AstroNotesTargetUI!=='undefined')globalThis.SoramiTargetUI=AstroNotesTargetUI;
