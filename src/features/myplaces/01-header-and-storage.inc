/* 観測記録と撮影ポイント（2026-10-16）。
   撮影ポイントはお気に入りそのもの（同期のまま、形を変えない）。観測記録は「どの地点から何が見えたか」で、
   このブラウザにログインID別に保存し、ログイン中はサーバーと同期する（2026-10-21〜。index.html の RecordSync）。
   撮影候補は新しく探さない。見えた組（地点×目標）で、既存の重なり計算を、記録された地点と目標に適用する。
   仕様: Vault「02_観測記録と撮影ポイント_仕様書」 */
(function () {
'use strict';
const RESULTS = { seen: { name: '見えた', mark: '◎' }, partial: { name: '一部隠れた', mark: '△' }, hidden: { name: '見えなかった', mark: '×' } };
const NEAR_KM = 0.02;            // お気に入りの同一判定（既存の ☆ と同じ 20m）
const MERGE_KM = 0.05;           // 記録するとき「近くの撮影ポイントに付けるか」を聞く距離
const DAY = 86400000;
const el = (id) => document.getElementById(id);
const key = () => AstroNotesLibrary.keys(auth?.loginId).observations;
const isText = (v, max = 2000) => typeof v === 'string' && v.length <= max;
const finite = (v) => Number.isFinite(v);

// 取り込んだものを信用しない（手で書き換えられる・壊れる）。描画側でも esc する
function clean(r) { return AstroNotesLibrary.cleanObservation(r); }
function load() { const raw = store.get(key(), []); return Array.isArray(raw) ? raw.map(clean).filter(Boolean) : []; }
let version = 0;
function save(list) { const ok = store.set(key(), list); if (ok) { version++; changed(); } return ok; }
const when = (r) => r.date ? Date.parse(r.date + 'T12:00:00+09:00') : r.createdAt;

const placeOf = (id) => favorites.find((f) => f.id === id) || null;
const placeNear = (p, km = NEAR_KM) => p && favorites.find((f) => AstroNotesTerrain.distanceKm(f.latitude, f.longitude, p.latitude, p.longitude) < km) || null;
// 地点×目標の状態は最新の記録で決める（古い記録は残す。木の伸び・工事で変わるため）
function newerRecord(r, best) {
  return !best || (r.registration&&!best.registration) || (r.registration===best.registration && (when(r)>when(best) || (when(r)===when(best) && r.updatedAt>=best.updatedAt))) || (!r.registration&&!best.registration && (when(r)>when(best) || (when(r)===when(best) && r.updatedAt>=best.updatedAt)));
}
function currentRecord(best, here) {
  if (best?.observer && here && (AstroNotesTerrain.distanceKm(here.latitude, here.longitude, best.observer.latitude, best.observer.longitude) >= NEAR_KM || Math.abs((here.eyeHeightAGL ?? 1.5) - best.observer.eyeHeightAGL) > 1)) return null;
  return best?.registration && best.removed ? null : best || null;
}
// A render or synchronous commit owns its snapshot. Do not retain it across edits, account switches or
// changes to a saved observer's coordinates/height.
function recordStatusIndex(list = load()) {
  const groups = new Map(), places = new Map();
  for (const f of favorites) if (!places.has(f.id)) places.set(f.id, f);
  for (const r of list) {
    let targets = groups.get(r.placeId);
    if (!targets) { targets = new Map(); groups.set(r.placeId, targets); }
    if (newerRecord(r, targets.get(r.target.key))) targets.set(r.target.key, r);
  }
  return { groups, places };
}
function statusOf(placeId, targetKey, list = load()) {
  let best = null;
  for (const r of list) if (r.placeId === placeId && r.target.key === targetKey && newerRecord(r, best)) best = r;
  return currentRecord(best, placeOf(placeId));
}
function placesFor(targetKey) {
  const index = recordStatusIndex(), shapes = shapeData(), out = [];
  for (const f of favorites) { const r = currentRecord(index.groups.get(f.id)?.get(targetKey), index.places.get(f.id)); if (r && r.result !== 'hidden') out.push({ place: withShape(f, shapes, index.places), record: r }); }
  return out;
}
function targetsSeenFrom(placeId, index = recordStatusIndex()) {
  return [...(index.groups.get(placeId)?.values() || [])].map(r => currentRecord(r, index.places.get(placeId))).filter(Boolean);
}
function badge(f) {
  const seen = targetsSeenFrom(f.id).filter((r) => r.result !== 'hidden');
  return [shapeFor(f)?shapeName(shapeFor(f)):'',seen.length?'見えた：'+seen.map(r=>r.target.name).join('・'):''].filter(Boolean).join(' ・ ');
}

// 目標は構図の一覧と同じもの（許可のある組み込み目標＋自分の目標）。自分で一時的に置いた目標は記録できない
const targetChoices = () => [...new Map([...aimTargetList(),...(sheetState?.targetDrafts||[]).map(x=>AstroNotesLibrary.targetFromFavorite(x.entry))].filter(t=>t.id!=='custom'&&finite(t.latitude)&&(t.parts||[]).length).map(t=>[t.id,t])).values()];
const resolveTarget = (k) => targetChoices().find((t) => t.id === k) || null;

// 検索・現在地・地図・既存地点を、従来の共通ピッカーから選ぶ。予測の地点は動かさない。
PLACE_PICKERS.records = { title: '撮影地点', custom: () => null, point: () => place,
  set: p => { if (!auth?.token || !toolAllowed('records')) return; if(sheetOwnerMatches()&&sheet?.open&&!sheetState.place.id){setDraftPlace(p);return;}recordFor(p, null, 'records'); } };
// Shape metadata follows the same account-local lifetime as visible targets.
const shapesKey=()=>AstroNotesLibrary.keys(auth?.loginId).shapes;
function shapeData(){const raw=store.get(shapesKey(),{});return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};}
function shapeFor(f, shapes=shapeData()){const r=shapes[f?.id];return r&&r.latitude===f.latitude&&r.longitude===f.longitude?AstroNotesShooting.cleanShape(r.shape):null;}
const withShape=(f,shapes=shapeData(),places=null)=>{
 const own=shapeFor(f,shapes),source=f?.sourcePlaceId&&(places?places.get(f.sourcePlaceId):favorites.find(p=>p.id===f.sourcePlaceId)),inherited=source&&shapeFor(source,shapes);
 const shape=own||(inherited&&AstroNotesShooting.shapeContains(inherited,f)?inherited:null);
 return {...f,...(shape?{shape}:{})};
};
const shapeName=s=>s?.type==='line'?'線':s?.type==='area'?'範囲':'点';
const shapeKey=s=>JSON.stringify(s||null);
async function candidateElevation(lat,lon){try{const g=await AstroNotesTerrain.groundElevation(lat,lon);return Number.isFinite(g)?g:null;}catch{return null;}}
function shapeIssue(result){
 const issues=result.issues||[];
 return issues.some(x=>x.reason==='limit')?'広いため調べ切れていない場所があります。記録で線・範囲を小さく分けて再試行してください。':issues.some(x=>x.reason==='invalid')?'線・範囲の形を確認してください。':result.failed?'標高などを取得できず、調べ切れていない場所があります。再試行してください。':'';
}
let shapeDialog=null,shapeMap=null,shapeEdit=null;
function rememberRecordLocation(selection){
 sheetState.locationSelection=selection;
 sheetState.locationKey=null;
}
const draftPoint=()=>Number.isFinite(sheetState?.place.latitude)&&Number.isFinite(sheetState?.place.longitude);
function setDraftPlace(p){
 if(!sheetOwnerMatches()||!AstroNotesShooting.point(p))return;
 const existing=placeNear(p);
 if(existing){openPlace(existing,'records');return;}
 sheetState.place={...p,id:null,name:sheetState.place.name||'',elevation:p.elevation??null,eyeHeightAGL:p.eyeHeightAGL??1.5};sheetState.newPlace=true;
 rememberRecordLocation(p);
 el('myRecordSaved').hidden=true;renderSheet();
}
function drawShape(ctx,project,s,{vertices=true,selected=-1}={}){
 if(!s?.vertices?.length)return;ctx.save();ctx.strokeStyle='#9ebed5';ctx.lineWidth=3;ctx.fillStyle='rgba(103,164,204,.18)';ctx.beginPath();
 s.vertices.forEach((p,i)=>{const q=project(p.latitude,p.longitude);if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});
 if(s.type==='area'&&s.vertices.length>=3){ctx.closePath();ctx.fill();}ctx.stroke();
 if(vertices)s.vertices.forEach((p,i)=>{const q=project(p.latitude,p.longitude);ctx.beginPath();ctx.arc(...q,i===selected?9:6,0,Math.PI*2);ctx.fillStyle=i===selected?'#fff':'#9ebed5';ctx.fill();ctx.strokeStyle='#263441';ctx.lineWidth=2;ctx.stroke();ctx.font='bold 11px sans-serif';
 ctx.fillStyle='#fff';ctx.fillText(String(i+1),q[0]+10,q[1]-8);});ctx.restore();
}
function shapeModeMarkup(type){
 const path=type==='point'?'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>':type==='line'?('<path d="M4 18L12 6l8 12"/><circle cx="4" cy="18" r="2"/><circle cx="12" cy="6" r="2"/>'+
 '<circle cx="20" cy="18" r="2"/>'):'<rect x="5" y="5" width="14" height="14" rx="3"/>';
 return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
}
function buildShapeEditor(){
 shapeDialog=document.createElement('dialog');shapeDialog.className='sheet';shapeDialog.id='myShapeSheet';shapeDialog.setAttribute('aria-labelledby','myShapeTitle');
 shapeDialog.innerHTML=`<div class="sheet-head"><strong id="myShapeTitle">撮影地点を選ぶ</strong><button type="button" id="shapeCancel">キャンセル</button></div><div class="sheet-body"><section id="shapeLocationPanel"><div class="my-actions">\
<input id="shapePlaceSearch" type="search" class="fav-in" placeholder="住所・地名・座標を検索" aria-label="撮影地点を検索"><button type="button" class="chip" id="shapePlaceSearchGo">検索</button></div><div id="shapePlaceResults"></div><details id="shapeSavedMenu"><summary id="shapeSearch"><span>お気に入り・履歴から選ぶ</span>\
<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div class="my-actions" role="group" aria-label="撮影地点の候補">\
<button type="button" class="chip" data-shape-source="favorites">お気に入り</button><button type="button" class="chip" data-shape-source="recent">履歴</button></div><div id="shapeSavedLocations" class="my-actions"></div></details></section><p class="tiny" id="shapeHelp"></p><div class="mapwrap">\
<canvas id="shapeCanvas" aria-label="地図を動かして中央のピンに撮影地点を合わせる"></canvas><svg id="shapeFixedPin" class="shape-fixed-pin" width="28" height="36" viewBox="0 0 24 30" aria-hidden="true">\
<path d="M12 29C9 23 2 16 2 10a10 10 0 0 1 20 0c0 6-7 13-10 19Z" fill="var(--accent)" stroke="var(--text)" stroke-width="1.5"/><circle cx="12" cy="10" r="3.5" fill="var(--bg)"/></svg><div class="mapzoom"><button id="shapeIn" type="button" aria-label="拡大">＋</button>\
<button id="shapeOut" type="button" aria-label="縮小">−</button></div></div><details id="shapeTypeMenu" class="shape-options"><summary id="shapeTypeLabel">線・範囲で指定</summary><div class="my-actions" id="shapeModes" role="group" aria-label="場所の指定方法"></div></details><div id="shapeVertexTools" hidden>\
<div class="my-actions"><button type="button" class="chip" id="shapeAddCenter">中心に点を追加</button><button type="button" class="chip" id="shapeUndo">1つ戻す</button></div><div class="my-actions"><select class="fav-in" id="shapeVertex" aria-label="編集する点"></select>\
<button type="button" class="chip" id="shapeMove">選んだ点を中心へ</button><button type="button" class="chip" id="shapeRemove">点を削除</button></div></div><p class="tiny" id="shapeStatus" role="status"></p><button type="button" class="fav-btn primary" id="shapeApply">この地点にする</button>\
<p class="tiny">戻った画面の「まとめて保存」で登録します。</p></div>`;

 document.body.append(shapeDialog);
 const oldModes=el('shapeTypeMenu'),modes=el('shapeModes'),toolbar=document.createElement('div');toolbar.className='map-shape-tools';
 const modeButton=document.createElement('button');modeButton.type='button';modeButton.id='shapeTypeLabel';modeButton.className='map-ctl';modeButton.setAttribute('aria-haspopup','menu');modeButton.setAttribute('aria-expanded','false');
 const modeMenu=document.createElement('div');modeMenu.id='shapeTypeMenu';modeMenu.className='map-layer-menu map-shape-menu';modeMenu.hidden=true;modeMenu.dataset.shapeMenu='';modeMenu.setAttribute('role','menu');modeMenu.setAttribute('aria-label','場所の指定方法');modeMenu.append(modes);
 oldModes.replaceWith(toolbar);toolbar.append(modeButton,modeMenu);el('shapeCanvas').closest('.mapwrap').append(toolbar);
 const closeModes=()=>{modeMenu.hidden=true;modeButton.setAttribute('aria-expanded','false');};
 modeButton.onclick=()=>{modeMenu.hidden=!modeMenu.hidden;modeButton.setAttribute('aria-expanded',String(!modeMenu.hidden));};
 document.addEventListener('pointerdown',e=>{if(!toolbar.contains(e.target))closeModes();});
 toolbar.addEventListener('keydown',e=>{if(e.key==='Escape'&&!modeMenu.hidden){e.preventDefault();e.stopPropagation();closeModes();modeButton.focus();}});
 shapeDialog.addEventListener('close',closeModes);

 for(const [type,label] of [['point','点'],['line','線'],['area','枠']]){const b=document.createElement('button');b.type='button';b.className='chip';b.innerHTML=shapeModeMarkup(type)+'<span>'+label+'</span>';b.setAttribute('role','menuitemradio');b.dataset.shapeMode=type;
 b.onclick=()=>{if(!shapeEditorCurrent())return;shapePointAtCenter();shapeEdit.undo.push(structuredClone(shapeEdit.value));shapeEdit.value.type=type;
 if(type==='point')shapeEdit.value.vertices=sheetState.place.id?[{latitude:sheetState.place.latitude,longitude:sheetState.place.longitude}]:[shapeMap.center()];shapeEdit.selected=-1;closeModes();renderShapeEditor();modeButton.focus({preventScroll:true});};el('shapeModes').append(b);}
 shapeMap=createMapView({canvas:'shapeCanvas',zoomIn:'shapeIn',zoomOut:'shapeOut'});
 shapeMap.setOverlay((ctx,{project,width,height})=>{if(!shapeEditorCurrent())return;if(shapeEdit.value.type==='point'){if(sheetState.place.id){const p=shapeEdit.value.vertices[0],q=project(p.latitude,p.longitude);ctx.save();ctx.beginPath();ctx.arc(q[0],q[1],7,0,Math.PI*2);ctx.fillStyle='#9ebed5';
 ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();ctx.restore();}return;}drawShape(ctx,project,shapeEdit.value,{selected:shapeEdit.selected});ctx.save();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(width/2-8,height/2);ctx.lineTo(width/2+8,height/2);
 ctx.moveTo(width/2,height/2-8);ctx.lineTo(width/2,height/2+8);ctx.strokeStyle='#18212b';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();ctx.restore();});
 const change=fn=>{if(!shapeEditorCurrent())return;shapeEdit.undo.push(structuredClone(shapeEdit.value));fn();renderShapeEditor();};
 const add=p=>{change(()=>{if(shapeEdit.value.type==='point')shapeEdit.value.vertices=[p];else if(shapeEdit.value.vertices.length<200){const i=shapeEdit.selected;shapeEdit.value.vertices.splice(i>=0?i+1:shapeEdit.value.vertices.length,0,p);}shapeEdit.selected=-1;});};
 shapeMap.onMove(()=>shapePointAtCenter());
 shapeMap.onPick(()=>{if(!shapeEditorCurrent()||shapeEdit.value.type==='point')return;add(shapeMap.center());});
 el('shapeAddCenter').onclick=()=>{if(shapeEdit?.value.type==='point'&&sheetState.place.id)return;add(shapeMap.center());};
 el('shapeUndo').onclick=()=>{if(!shapeEditorCurrent()||!shapeEdit.undo.length)return;shapeEdit.value=shapeEdit.undo.pop();shapeEdit.selected=-1;renderShapeEditor();};
 el('shapeVertex').onchange=()=>{shapeEdit.selected=Number(el('shapeVertex').value);renderShapeEditor();};
 el('shapeMove').onclick=()=>change(()=>{if(shapeEdit.selected>=0)shapeEdit.value.vertices[shapeEdit.selected]=shapeMap.center();});
 el('shapeRemove').onclick=()=>change(()=>{if(shapeEdit.selected>=0)shapeEdit.value.vertices.splice(shapeEdit.selected,1);shapeEdit.selected=-1;});
 let clearSearch=null;
 const move=p=>{if(!shapeEditorCurrent()||!AstroNotesLibrary.point(p))return;clearSearch?.();el('shapePlaceSearch').blur?.();shapeEdit.searchPlace=structuredClone(p);shapeMap.setView(p.latitude,p.longitude,p.zoom??16);shapePointAtCenter();
 el('shapeSavedMenu').open=false;};
 clearSearch=wireSearchBox('shapePlaceSearch','shapePlaceResults',move,move,{near:()=>shapeMap.center(),isCurrent:()=>shapeEditorCurrent()&&!el('shapeLocationPanel').hidden});
 el('shapeSavedMenu').addEventListener('toggle',renderLocations);
 function renderLocations(){
  if(!shapeEditorCurrent())return;
  const source=shapeEdit.locationSource||'favorites';
  for(const b of shapeDialog.querySelectorAll('[data-shape-source]'))b.setAttribute('aria-pressed',String(b.dataset.shapeSource===source));
  const rows=source==='favorites'?favorites:(typeof recentHistory!=='undefined'?recentHistory.history?.list('places')||[]:[]).map(r=>r.value);
  const list=el('shapeSavedLocations');list.replaceChildren();
  for(const f of rows){const b=document.createElement('button');b.type='button';b.className='chip';b.textContent=f.name;b.onclick=()=>move(f);list.append(b);}
  if(!rows.length){const empty=document.createElement('p');empty.className='tiny';empty.textContent=source==='favorites'?'お気に入りはありません。':'履歴はありません。';list.append(empty);}
 }
 for(const b of shapeDialog.querySelectorAll('[data-shape-source]'))b.onclick=()=>{if(!shapeEditorCurrent())return;shapeEdit.locationSource=b.dataset.shapeSource;renderLocations();};
 const closeShape=()=>{shapePointAtCenter();if(shapeEditorCurrent()&&shapeKey(shapeEdit.value)!==shapeEdit.initial&&!confirm('変更を保存せず閉じますか？'))return;shapeDialog.close();};
 el('shapeCancel').onclick=closeShape;
 shapeDialog.addEventListener('cancel',e=>{e.preventDefault();closeShape();});
 shapeDialog.addEventListener('close',()=>{shapeEdit=null;});
 el('shapeApply').onclick=()=>{
  if(!shapeEditorCurrent())return;
  shapePointAtCenter();
  const value=shapeEdit.value,shape=value.type==='point'?null:AstroNotesShooting.cleanShape(value);
  if(value.type==='point'?!value.vertices.length:!shape)return;
  if(!sheetState.place.id){
   const p=value.vertices[0],existing=placeNear(p),candidate=shapeEdit.searchPlace;
   if(existing){
    const ctx=sheetState.ctx,targets=sheetState.draftTargets,drafts=sheetState.targetDrafts||[];
    shapeDialog.close();openPlace(existing,ctx);
    sheetState.draftTargets=[...new Map([...sheetState.draftTargets,...targets].map(t=>[t.key,t])).values()];
    sheetState.targetDrafts=drafts;if(shape)sheetState.draftShape=shape;renderSheet();return;
   }
   const nearCandidate=candidate&&AstroNotesTerrain.distanceKm(candidate.latitude,candidate.longitude,p.latitude,p.longitude)<.02;
   const eye=nearCandidate?(candidate.eyeHeightAGL??aimObserverEye(aimSavedFrom(candidate))):sheetState.place.eyeHeightAGL??1.5;
   const ground=nearCandidate?candidate.groundManualM??candidate.elevation:null;
   const sameLocation=sameRecordLocation(p,sheetState.place);
   sheetState.place={
    id:null,name:sheetState.place.name||'',subtitle:sameLocation?sheetState.place.subtitle:undefined,
    latitude:p.latitude,longitude:p.longitude,
    elevation:ground??(p.latitude===sheetState.place.latitude&&p.longitude===sheetState.place.longitude?sheetState.place.elevation??null:null),
    eyeHeightAGL:eye,
   };
   sheetState.newPlace=true;
   if(!sameLocation||candidate)rememberRecordLocation(sameRecordLocation(candidate,p)?candidate:null);
  }
  sheetState.draftShape=shape;el('myRecordSaved').hidden=true;shapeDialog.close();renderSheet();
 };
}
function shapePointAtCenter(){
 if(!shapeEditorCurrent()||shapeEdit.value.type!=='point'||sheetState.place.id)return;
 const p=shapeMap.center();if(AstroNotesLibrary.point(p))shapeEdit.value.vertices=[{latitude:p.latitude,longitude:p.longitude}];
}
function shapeEditorCurrent(){return !!shapeEdit&&sheetOwnerMatches()&&shapeEdit.owner===auth?.token&&shapeEdit.state===sheetState;}
function renderShapeEditor(){
 if(!shapeEditorCurrent())return;const s=shapeEdit.value,type=s.type;
 el('shapeCanvas').setAttribute('aria-label',type==='point'?'地図を動かして中央のピンに撮影地点を合わせる':'地図を動かして中央の＋に追加する点を合わせる');
 el('shapeTypeLabel').innerHTML=shapeModeMarkup(type);el('shapeTypeLabel').setAttribute('aria-label','指定方法：'+({point:'点',line:'線',area:'枠'}[type]));el('shapeTypeLabel').title=el('shapeTypeLabel').getAttribute('aria-label');
 el('shapeFixedPin').toggleAttribute('hidden',type!=='point'||!!sheetState.place.id);el('shapeLocationPanel').hidden=type==='point'&&!!sheetState.place.id;el('shapeVertexTools').hidden=type==='point';el('shapeStatus').hidden=type==='point';
 el('shapeApply').textContent=type==='point'?(sheetState.place.id?'この地点のまま戻る':'この地点にする'):'この'+shapeName(s)+'にする';
 for(const b of el('shapeModes').children){b.setAttribute('aria-pressed',String(b.dataset.shapeMode===type));b.setAttribute('aria-checked',String(b.dataset.shapeMode===type));}
 el('shapeHelp').textContent=type==='point'?(sheetState.place.id?'登録済みの撮影地点です。線・範囲へ変更できます。':'地図を動かしてピンを撮影地点に合わせます。'):type==='line'?'地図を動かして中央の＋を合わせ、地図内のどこかをタップして順につなぎます。点は常に＋の位置に追加します。編集する点は下の一覧で選べます。':'地図を動かして中央の＋を外周に合わせ、地図内のどこかをタップして囲みます。点は常に＋の位置に追加します。最後と最初の点をつないだ内側が範囲です。';
 const select=el('shapeVertex');select.disabled=type==='point';select.replaceChildren(new Option('点を選んで編集','-1'),...s.vertices.map((_,i)=>new Option('点 '+(i+1),String(i))));select.value=String(shapeEdit.selected);
 el('shapeMove').disabled=el('shapeRemove').disabled=shapeEdit.selected<0;el('shapeUndo').disabled=!shapeEdit.undo.length;
 el('shapeAddCenter').disabled=type==='point'?!!sheetState.place.id:s.vertices.length>=200;el('shapeAddCenter').textContent=type==='point'?'中心を撮影地点にする':'中心に点を追加';
 const clean=type==='point'?null:AstroNotesShooting.cleanShape(s);el('shapeApply').disabled=type==='point'?!s.vertices.length:!clean;
 el('shapeStatus').textContent=type==='point'?(s.vertices.length?'点として登録できます。':'撮影地点を置いてください。'):`${s.vertices.length}点${clean?' ・ '+shapeName(clean)+'として登録できます':type==='line'?' ・ 2点以上を置いてください。同じ点は続けて置けません。':' ・ 3点以上で囲んでください。交差する枠は登録できません。'}`;
 shapeMap.redraw();
}
function openShapeEditor(mode){
 if(!sheetOwnerMatches())return;if(!shapeDialog)buildShapeEditor();
 const s=sheetState.draftShape;const center=draftPoint()?sheetState.place:place;shapeEdit={owner:auth.token,state:sheetState,selected:-1,undo:[],value:s?structuredClone(s):{type:'point',vertices:mode&&mode!=='point'?[]:[{latitude:center.latitude,longitude:center.longitude}]}};
 if(typeof mode==='string')shapeEdit.value.type=mode;
 // 既存地点の代表点は動かさず、形だけを編集する。新規では未保存のまま地図を開く。
 if(sheetState.place.id&&shapeEdit.value.type==='point')shapeEdit.value.vertices=[{latitude:sheetState.place.latitude,longitude:sheetState.place.longitude}];
 shapeEdit.initial=shapeKey(shapeEdit.value);
 el('shapeTypeMenu').open=false;el('shapeLocationPanel').hidden=false;el('shapeSavedMenu').open=false;el('shapePlaceSearch').value='';el('shapePlaceSearch').dispatchEvent(new Event('input'));
 showSheet(shapeDialog);shapeMap.open(s?.vertices[0]||(draftPoint()?sheetState.place:place),16);
 if(s){const v=s.vertices,lat0=Math.min(...v.map(p=>p.latitude)),lat1=Math.max(...v.map(p=>p.latitude)),lon0=Math.min(...v.map(p=>p.longitude)),lon1=Math.max(...v.map(p=>p.longitude)),lat=(lat0+lat1)/2;
 shapeMap.setView(lat,(lon0+lon1)/2,Math.min(17,Math.log2(220/(256*Math.max(.00001,(lon1-lon0)/360))),Math.log2(220/(256*Math.max(.00001,(lat1-lat0)/(360*Math.cos(lat*Math.PI/180)))))));}
 renderShapeEditor();
}

