const RecordAlignment=(function createRecordAlignmentPolicy({isMountain,limbs}){
 const parts=t=>(t?.parts||[]).filter(p=>typeof p.id==='string'&&p.id!=='__whole'&&Number.isFinite(p.m));
 const whole=t=>({partId:isMountain(t)?null:'__whole',limb:'center',matchMode:'overlap'});
 function clean(t,v){if(!v)return whole(t);if(v.partId==='__whole'||v.matchMode==='overlap'&&!v.partId)return whole(t);
 if(v.matchMode==='overlap'){const part=parts(t).find(p=>p.id===v.partId);return part?{partId:part.id,limb:'center',matchMode:'overlap'}:null;}
 const part=v.partId==null?parts(t)[0]:parts(t).find(p=>p.id===v.partId);if(v.matchMode!=='limb'||!part||!limbs.some(l=>l.id===v.limb))return null;
 return {partId:part.id,limb:v.limb,matchMode:'limb'};}
 const map=p=>p?.recordAlignments==null?{}:typeof p.recordAlignments==='object'&&!Array.isArray(p.recordAlignments)?p.recordAlignments:null;
 const key=p=>map(p)===null?'invalid:'+JSON.stringify(p.recordAlignments):JSON.stringify(Object.entries(map(p)).sort(([a],[b])=>a.localeCompare(b)).map(([id,v])=>[id,v?.partId??null,v?.limb,v?.matchMode]));
 const text=(t,v)=>v?.matchMode==='overlap'?(v.partId&&v.partId!=='__whole'?(parts(t).find(p=>p.id===v.partId)?.name||'部位')+'を通過':'全体'):(parts(t).find(p=>p.id===v?.partId)?.name||'部位')+'・'+(limbs.find(l=>l.id===v?.limb)?.name||'真ん中');
 return {parts,whole,clean,map,key,text};
})({isMountain:aimIsMountain,limbs:AstroNotesAlign.LIMBS});
function recordAlignmentInit(){const s=sheetState;if(!s||s.ctx!=='records'||s.alignmentDraft)return;s.alignmentDraft=structuredClone(RecordAlignment.map(s.place)||{});s.alignmentBaseline=RecordAlignment.key(placeOf(s.place.id)||s.place);}
function recordAlignmentDirty(){return sheetState?.ctx==='records'&&!!sheetState.alignmentDraft&&RecordAlignment.key({recordAlignments:sheetState.alignmentDraft})!==sheetState.alignmentBaseline;}
function applyRecordAlignments(){
 const s=sheetState;if(s?.ctx!=='records')return true;recordAlignmentInit();const selected=[];
 for(const t of s.draftTargets){const target=resolveTarget(t.key),value=RecordAlignment.clean(target,s.alignmentDraft[t.key]);if(!value)return false;if(value.matchMode!=='overlap'||value.partId&&value.partId!=='__whole')selected.push([t.key,value]);}
 if(selected.length)s.place.recordAlignments=Object.fromEntries(selected);else delete s.place.recordAlignments;return true;
}
function alignmentControls(host,target,value,{body=null,key='',summitOnly=false,change}){
 const options=[['__whole','全体'],...RecordAlignment.parts(target).map(p=>[p.id,p.name||p.id])],canonical=RecordAlignment.clean(target,value),signature=JSON.stringify([target?.id,options,summitOnly]);
 if(host.dataset.alignmentSignature!==signature||!host.firstElementChild){
  host.dataset.alignmentSignature=signature;host.replaceChildren();const label=document.createElement('label');label.className='record-alignment-position';const title=document.createElement('span');title.className='tiny';title.textContent='重ねる位置';const select=document.createElement('select');
  select.className='fav-in';select.setAttribute('aria-label',target.name+'に重ねる位置');select.dataset.recordAlignment=key;select.replaceChildren(...options.map(([id,name])=>new Option(name,id)));label.append(title,select);
  if(summitOnly)label.style.display="none";host.append(label);
  const legacy=document.createElement('div'),legacyText=document.createElement('p'),passage=document.createElement('button');
  legacy.className='record-alignment-legacy';legacyText.className='tiny';passage.type='button';passage.className='chip';passage.textContent='通過条件に変更';
  legacy.append(legacyText,passage);host.append(legacy);
 }
 const select=host.querySelector('select'),legacy=host.querySelector('.record-alignment-legacy');
 legacy.hidden=!canonical||canonical.matchMode!=='limb'||body!==null&&!AstroNotesBodies.definition(body)?.limbs;
 legacy.querySelector('p').textContent=legacy.hidden?'':'以前の条件：'+RecordAlignment.text(target,canonical);
 const invalid=select.querySelector('option[value="invalid"]');if(invalid)invalid.remove();if(!canonical){const o=new Option('部位を選び直してください','invalid');o.disabled=true;select.prepend(o);}select.value=canonical?.partId??(canonical?.matchMode==='overlap'?'__whole':'invalid');
 select.onchange=()=>{
  const next=select.value==='__whole'?RecordAlignment.whole(target):RecordAlignment.clean(target,{partId:select.value,limb:'center',
  matchMode:'overlap'});if(next)change(next);};
 legacy.querySelector('button').onclick=()=>select.onchange();
}
function appendRecordAlignment(row,t){
 if(sheetState?.ctx!=='records')return;recordAlignmentInit();const target=resolveTarget(t.key);if(!target)return;const box=document.createElement('div');box.className='record-alignment-editor';row.append(box);
 alignmentControls(box,target,sheetState.alignmentDraft[t.key],{key:t.key,change:next=>{if(!sheetOwnerMatches())return;
 if(next.matchMode==='overlap'&&(!next.partId||next.partId==='__whole'))delete sheetState.alignmentDraft[t.key];else sheetState.alignmentDraft[t.key]=next;applyRecordAlignments();renderSheet();
 requestAnimationFrame(()=>{const nextBox=[...sheet.querySelectorAll('[data-record-alignment]')].find(n=>n.dataset.recordAlignment===t.key)?.closest('.record-alignment-editor');
 nextBox?.querySelector('select')?.focus({preventScroll:true});});}});
}
function renderSkyAlignment(s){
 const detail=el('skyMapAlignmentDetails'),host=el('skyMapAlignmentControls');const summitOnly=aimIsMountain(s?.target);detail.hidden=!s?.target||globalThis.AstroNotesTrialOverlap?.isAll(s)===true||summitOnly;
 if(!el('skyMapAlignmentSummary').firstElementChild)el('skyMapAlignmentSummary').innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6.5"/><circle cx="15.5" cy="15.5" r="6.5"/></svg><span>重ね方</span>';
 if(detail.hidden){host.replaceChildren();delete host.dataset.alignmentSignature;return;}
 alignmentControls(host,s.target,s,{body:s.body,summitOnly,change:next=>{if(skySession!==s||!auth?.token||!toolAllowed('skymap'))return;SkyMapUI.setAlignment(next.partId,next.limb,next.matchMode);}});
}
function recordMatchOpts(target,place,body){
 const map=RecordAlignment.map(place);if(map===null)return null;const value=RecordAlignment.clean(target,map[target.key||target.id]);if(!value)return null;return body&&!AstroNotesBodies.definition(body)?.limbs?{...value,limb:'center'}:value;
}
function saveRecordAlignmentMetadata(plan,args){
 const before=args.favorites.find(f=>f.id===args.place.id),next=plan.favorites.find(f=>f.id===args.place.id);if(!next)return plan;
 if(RecordAlignment.key(before)!==RecordAlignment.key(args.place)){if(args.place.recordAlignments)next.recordAlignments=structuredClone(args.place.recordAlignments);else delete next.recordAlignments;if(!plan.changedFavorites.includes(next.id))plan.changedFavorites.push(next.id);}
 if(JSON.stringify(next).length>20000)throw Error('撮影地点の設定が多すぎて保存できません。重ね方の指定を減らしてください');return plan;
}
function prepareAlignedQuickRecord(args){
 const plan=AstroNotesLibrary.prepareQuickRecord(args),s=globalThis.TrialExplore?.active()?SkyMapUI.selectionState():null;
 if(!s?.target||s.target.id!==args.target.id)return plan;
 const value=RecordAlignment.clean(args.target,s);if(!value)throw Error('重ね方を確認してください');
 const knownKey=args.target.key||args.target.id,records=plan.observations.filter(r=>r.placeId===plan.place.id&&!r.removed),added=plan.observations.slice(args.observations.length).filter(r=>r.placeId===plan.place.id&&!r.removed),
 matching=records.filter(r=>r.target.latitude===args.target.latitude&&r.target.longitude===args.target.longitude&&r.target.name===args.target.name),keys=[...new Set(matching.map(r=>r.target.key))];
 const targetKey=records.some(r=>r.target.key===knownKey)?knownKey:added.length===1?added[0].target.key:keys.length===1?keys[0]:null;if(!targetKey){if(value.matchMode==='overlap')return plan;throw Error('重ね方を保存できません。記録の編集から対象を追加してください');}
 const next=plan.favorites.find(f=>f.id===plan.place.id),old=RecordAlignment.key(next),map={...(next.recordAlignments||{})};

 if(value.matchMode==='overlap'&&(!value.partId||value.partId==='__whole'))delete map[targetKey];else map[targetKey]=value;if(Object.keys(map).length)next.recordAlignments=map;else delete next.recordAlignments;
 if(old!==RecordAlignment.key(next)){plan.already=false;if(!plan.changedFavorites.includes(next.id))plan.changedFavorites.push(next.id);}if(JSON.stringify(next).length>20000)throw Error('撮影地点の設定が多すぎて保存できません。重ね方の指定を減らしてください');return plan;
}

function recordEventOptions(result,opts){const map=rows=>(rows||[]).map(row=>({...row,event:{...row.event,partId:opts.partId,limb:opts.limb,matchMode:opts.matchMode}}));return Array.isArray(result)?map(result):{...result,rows:map(result?.rows)};}

// Temporary preview height. The registered height range remains a search condition.
let previewEyePending=null,previewEyeFrame=0,previewEyeRuler=null,previewEyeAdjustmentStamp=null;
function previewEyeStamp(s=SkyMapUI.selectionState()){return !s?.observer||!globalThis.TrialExplore?.active()||el('skyMapView').dataset.exploreStage!=='preview'||el('aimLook').hidden||!el('aimLook').querySelector('[data-look-canvas]')?null:JSON.stringify([auth?.token,auth?.loginId,
accessState.generation,s.observer.latitude,s.observer.longitude,s.target?.id,s.body,s.partId,s.limb,s.matchMode]);}
function eyeAdjustmentFor(s){return !!previewEyeAdjustmentStamp&&previewEyeAdjustmentStamp===previewEyeStamp(s);}
function previewEyeValue(){const s=SkyMapUI.selectionState(),ground=SkyMapUI.workspaceHost()?.session.ground;return s?.observer?aimObserverAt(s.observer,ground).eyeM:NaN;}
function applyPreviewEyeHeight(value){
 value=String(value).normalize('NFKC').trim();
 const stamp=previewEyeStamp();if(!stamp)return;
 if(String(value).trim()===''||!Number.isFinite(Number(value))||Number(value)<0||Number(value)>700){el('previewEyeError').textContent='0〜700mで入力してください';el('previewEyeError').hidden=false;return;}
 const height=Math.round(Number(value)*10)/10;el('previewEyeError').hidden=true;previewEyePending={height,stamp};el('previewEyeValue').value=String(height);
 if(previewEyeFrame)cancelAnimationFrame(previewEyeFrame);
 previewEyeFrame=requestAnimationFrame(()=>{previewEyeFrame=0;const next=previewEyePending;previewEyePending=null;if(next&&next.stamp===previewEyeStamp()){previewEyeAdjustmentStamp=next.stamp;SkyMapUI.setEyeHeight(next.height);}});
}
function renderPreviewEyeHeight(){
 const look=el('aimLook'),scene=el('exploreScenePanel');if(!look||!scene)return;
 let box=el('previewEyeHeightControls');
 if(!box){
  previewEyeRuler?.destroy();
  box=document.createElement('section');box.id='previewEyeHeightControls';box.setAttribute('aria-label','目線の高さ');
  box.innerHTML=('<div class="preview-eye-row"><div class="preview-eye-tools"><label class="preview-eye-scale" for="previewEyeValue">目線（地上から）</label><div class="numeric-ruler-track">'+
  '<div id="previewEyeRuler" class="sky-map-timeline numeric-ruler" role="slider" tabindex="0" aria-label="目線の高さを横スクロールして調整"></div><span class="sky-map-timeline-center" aria-hidden="true"></span></div></div><label class="preview-eye-value">'+
  '<input type="text" id="previewEyeValue" inputmode="decimal" min="0" max="700" step="0.1" aria-label="目線の高さ（地上からメートル）"><span>m</span></label></div><p id="previewEyeError" class="tiny" role="status" hidden></p>');
  AstroNotesScrollTimeline.focusEnd(box.querySelector('#previewEyeValue'));
  look.after(box);el('previewEyeValue').onchange=()=>applyPreviewEyeHeight(el('previewEyeValue').value);el('previewEyeValue').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyPreviewEyeHeight(el('previewEyeValue').value);}};

  const rulerRoot=el('previewEyeRuler');previewEyeRuler=AstroNotesScrollTimeline.mountNumeric({root:rulerRoot,numeric:{min:0,max:700,step:.1,precision:.1,pixels:4,labelEvery:10,label:'目線の高さを横スクロールして調整'},getAt:()=>previewEyePending?.height??previewEyeValue(),getObserver:previewEyeStamp,
  enabled:()=>rulerRoot.isConnected&&el('previewEyeRuler')===rulerRoot&&!!previewEyeStamp(),format:v=>String(Math.round(v*10)/10),describe:v=>v+'m',onChange:applyPreviewEyeHeight});
 }
 const stamp=previewEyeStamp();box.hidden=!stamp;
 if(previewEyePending&&previewEyePending.stamp!==stamp){if(previewEyeFrame)cancelAnimationFrame(previewEyeFrame);previewEyeFrame=0;previewEyePending=null;previewEyeRuler?.stop();}
 if(!stamp){if(previewEyeFrame)cancelAnimationFrame(previewEyeFrame);previewEyeFrame=0;previewEyePending=null;previewEyeRuler?.stop();previewEyeAdjustmentStamp=null;return;}
 const anchor=look.querySelector('.aim-lens')||look;if(box.previousElementSibling!==anchor)anchor.after(box);
 const height=previewEyePending?.height??previewEyeValue();if(Number.isFinite(height)){
  if(document.activeElement!==el('previewEyeValue'))el('previewEyeValue').value=String(Math.round(height*10)/10);
  previewEyeRuler?.sync(height,'number');
 }
}
document.addEventListener('astronotes-search-state',renderPreviewEyeHeight);
document.addEventListener('astronotes-preview-leave',()=>{if(previewEyeFrame)cancelAnimationFrame(previewEyeFrame);previewEyeFrame=0;previewEyePending=null;previewEyeAdjustmentStamp=null;previewEyeRuler?.stop();if(el('previewEyeHeightControls'))el('previewEyeHeightControls').hidden=true;});

const RecordHeight=(function createRecordHeightPolicy(){
 const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
 const range=value=>value&&finite(value.min,0,700)&&finite(value.max,0,700)&&value.min<value.max&&Math.abs(value.min*10-Math.round(value.min*10))<1e-7&&Math.abs(value.max*10-Math.round(value.max*10))<1e-7?{min:Math.round(value.min*10)/10,max:Math.round(value.max*10)/10}:null;
 const key=p=>JSON.stringify([p?.latitude,p?.longitude,p?.elevation??null,p?.groundManualM??null,p?.eyeHeightAGL??1.5,p?.eyeHeightRangeAGL??null]);
 const draft=p=>({mode:p?.eyeHeightRangeAGL?'range':'fixed',ground:String(Number.isFinite(p?.groundManualM)?p.groundManualM:Number.isFinite(p?.elevation)?p.elevation:''),fixed:String(p?.eyeHeightAGL??1.5),min:String(p?.eyeHeightRangeAGL?.min??''),max:String(p?.eyeHeightRangeAGL?.max??'')});
 function parse(d,fallbackEye=1.5){
  const num=s=>typeof s==='string'&&s.trim()?Number(s):NaN,eye=num(d.fixed),g=num(d.ground);
  if(d.ground.trim()&&!finite(g,-500,9000))throw Error('標高は−500〜9000mで入力してください');
  if(d.mode==='range'){const value=range({min:num(d.min),max:num(d.max)});if(!value)throw Error('高さの下限と上限を0〜700m・0.1m単位で入力してください（下限＜上限）');return {ground:Number.isFinite(g)?g:null,eye:finite(eye,0,700)?eye:finite(fallbackEye,0,700)?fallbackEye:1.5,range:value};}
  if(!finite(eye,0,700))throw Error('目線の高さは0〜700mで入力してください');
  return {ground:Number.isFinite(g)?g:null,eye,range:null};
 }
 return {range,key,draft,parse};
})();
// Inside MyPlacesUI. Only the record editor exposes this policy; Explore stays fixed-height.
let recordHeightRequestSeq=0;
function recordHeightInit(){
 const s=sheetState;if(!s||s.ctx!=='records')return;const location=JSON.stringify([s.place.latitude,s.place.longitude]);
 if(s.heightDraft&&s.heightLocation===location)return;
 s.heightLocation=location;s.heightBaseline=RecordHeight.key(placeOf(s.place.id)||s.place);s.heightDraft=RecordHeight.draft(s.place);s.heightFallback=s.place.eyeHeightAGL??1.5;s.heightInitialDraft=JSON.stringify(s.heightDraft);s.heightGroundAttempted=false;s.heightGroundError='';
 s.heightRequest=++recordHeightRequestSeq;
}
function recordHeightDirty(){return sheetState?.ctx==='records'&&!!sheetState?.heightDraft&&(JSON.stringify(sheetState.heightDraft)!==sheetState.heightInitialDraft||RecordHeight.key(sheetState.place)!==sheetState.heightBaseline);}
function applyRecordHeightDraft(show=false){
 if(sheetState?.ctx!=='records'||!sheetState.heightDraft)return true;
 try{const value=RecordHeight.parse(sheetState.heightDraft,sheetState.heightFallback),p=sheetState.place;p.eyeHeightAGL=value.eye;sheetState.heightFallback=value.eye;p.elevation=value.ground;if(value.range)p.eyeHeightRangeAGL=value.range;else delete p.eyeHeightRangeAGL;
 if(show)el('myHeightError').hidden=true;return true;}
 catch(error){if(show){el('myHeightError').textContent=error.message;el('myHeightError').hidden=false;}return false;}
}
function recordHeightGround(retry=false){
 const s=sheetState;if(!sheetOwnerMatches()||!draftPoint()||s.heightLoading||(!retry&&s.heightGroundAttempted))return;
 s.heightGroundAttempted=true;s.heightLoading=true;s.heightGroundError='';const request=++recordHeightRequestSeq;s.heightRequest=request;const lat=s.place.latitude,lon=s.place.longitude;
 if(retry){s.heightDraft.ground='';s.place.elevation=null;s.place.groundManualM=null;}
 renderRecordHeight(false);
 void candidateElevation(lat,lon).then(value=>{
  if(sheetState!==s||!sheetOwnerMatches()||!sheet.open||request!==s.heightRequest||lat!==s.place.latitude||lon!==s.place.longitude)return;
  s.heightLoading=false;if(Number.isFinite(value)){s.heightDraft.ground=String(Math.round(value*10)/10);s.place.elevation=Math.round(value*10)/10;s.place.groundManualM=null;}else s.heightGroundError='標高を取得できませんでした。再取得または入力してください。';
  renderSheet();
 });
}
function buildRecordHeight(){
 const box=document.createElement('fieldset');box.id='myRecordHeight';box.className='record-height-editor';
 box.innerHTML=`<legend>撮影する高さ</legend><label class="record-height-label" for="myHeightGround">地面の標高</label><div class="record-height-ground"><label class="record-height-number"><input id="myHeightGround" type="number" inputmode="decimal" min="-500" max="9000" step="any" aria-label="地面の標高（メートル）">\
<span>m</span></label><button type="button" class="chip" id="myHeightGroundRetry">再取得</button></div><p class="tiny" id="myHeightGroundError" role="status" hidden></p><div class="record-height-label">目線（地上から）</div><div class="record-height-modes" role="group" aria-label="目線の高さの指定方法">\
<button type="button" id="myHeightFixedMode">固定</button><button type="button" id="myHeightRangeMode">範囲</button></div><div id="myHeightFixedFields" class="record-height-values"><label class="record-height-number">\
<input id="myHeightFixed" type="number" inputmode="decimal" min="0" max="700" step="any" aria-label="目線の高さ（メートル）"><span>m</span></label></div><div id="myHeightRangeFields" class="record-height-values" hidden><label><span class="tiny">下限</span><span class="record-height-number">\
<input id="myHeightMin" type="number" inputmode="decimal" min="0" max="700" step="0.1" aria-label="目線の高さの下限（メートル）"><span>m</span></span></label><label><span class="tiny">上限</span><span class="record-height-number">\
<input id="myHeightMax" type="number" inputmode="decimal" min="0" max="700" step="0.1" aria-label="目線の高さの上限（メートル）"><span>m</span></span></label></div><p id="myHeightError" class="warn" role="status" hidden></p>`;
 el('myRecordPickTarget').closest('.my-input-field').before(box);
 for(const [id,key]of [['myHeightGround','ground'],['myHeightFixed','fixed'],['myHeightMin','min'],['myHeightMax','max']])el(id).oninput=()=>{if(!sheetOwnerMatches())return;recordHeightInit();sheetState.heightDraft[key]=el(id).value;
 if(key==='ground'){sheetState.heightRequest=++recordHeightRequestSeq;sheetState.heightLoading=false;sheetState.heightGroundAttempted=true;sheetState.heightGroundError='';const n=Number(el(id).value);sheetState.place.groundManualM=el(id).value.trim()&&Number.isFinite(n)?n:null;
 }applyRecordHeightDraft(true);renderRecordHeight(false);el('myRecordSave').disabled=!draftPoint()||!!sheetState.locationPending||!draftChanged()||!!sheetState.heightLoading||!applyRecordHeightDraft();el('myPlacePlanning').hidden=!sheetState.place.id||draftChanged();};
 for(const [id,mode]of [['myHeightFixedMode','fixed'],['myHeightRangeMode','range']])el(id).onclick=()=>{if(!sheetOwnerMatches())return;recordHeightInit();sheetState.heightDraft.mode=mode;applyRecordHeightDraft();renderSheet();};
 el('myHeightGroundRetry').onclick=()=>recordHeightGround(true);
}
function renderRecordHeight(loadGround=true){
 if(!el('myRecordHeight')||!sheetState)return;const s=sheetState;el('myRecordHeight').hidden=s.ctx!=='records'||!draftPoint();if(el('myRecordHeight').hidden)return;recordHeightInit();const d=s.heightDraft;
 for(const [id,key]of [['myHeightGround','ground'],['myHeightFixed','fixed'],['myHeightMin','min'],['myHeightMax','max']])if(document.activeElement!==el(id))el(id).value=d[key];
 el('myHeightGround').placeholder=s.heightLoading?'取得中…':'標高を入力';el('myHeightGroundRetry').disabled=!!s.heightLoading;el('myHeightGroundError').textContent=s.heightGroundError;el('myHeightGroundError').hidden=!s.heightGroundError;
 el('myHeightFixedMode').setAttribute('aria-pressed',String(d.mode==='fixed'));el('myHeightRangeMode').setAttribute('aria-pressed',String(d.mode==='range'));el('myHeightFixedFields').hidden=d.mode!=='fixed';el('myHeightRangeFields').hidden=d.mode!=='range';
 applyRecordHeightDraft();
 if(loadGround&&!d.ground.trim()&&!s.heightGroundAttempted)recordHeightGround();
}
function prepareHeightRecord(args){
 if(sheetState?.ctx!=='records')return AstroNotesLibrary.prepareRecord(args);
 const policy=RecordHeight.range(args.place.eyeHeightRangeAGL);if(args.place.eyeHeightRangeAGL&&!policy)throw Error('高さの範囲を確認してください');
 const before=args.favorites.find(f=>f.id===args.place.id),plan=AstroNotesLibrary.prepareRecord(args),next=plan.favorites.find(f=>f.id===args.place.id);if(!next)return plan;
 const changed=!before||RecordHeight.key(before)!==RecordHeight.key(args.place);
 if(changed){next.elevation=args.place.elevation??null;next.groundManualM=args.place.groundManualM??null;next.eyeHeightAGL=args.place.eyeHeightAGL??1.5;if(policy)next.eyeHeightRangeAGL=policy;else delete next.eyeHeightRangeAGL;
 if(!plan.changedFavorites.includes(next.id))plan.changedFavorites.push(next.id);
  if(before&&(before.eyeHeightAGL!==next.eyeHeightAGL||before.elevation!==next.elevation)){const old=new Set(args.initialTargets.map(t=>t.key||t.id));plan.observations.push(...AstroNotesLibrary.registrationChanges(next,[],args.targets.filter(t=>old.has(t.key||t.id))));}
 }
 return saveRecordBodyMetadata(saveRecordAlignmentMetadata(plan,args),args);
}

function recordHeightText(p){const r=RecordHeight.range(p?.eyeHeightRangeAGL);return r?'地上から '+r.min+'〜'+r.max+'m':'地上から '+(p?.eyeHeightAGL??1.5)+'m';}

// A solver belongs to one caller's job: its bounded memo must never cross owner/revision/air epochs.
function recordHeightSolver(deps){
 return createRecordHeightCandidates({shooting:AstroNotesShooting,align:AstroNotesAlign,bodies:AstroNotesBodies,atmosphere:AstroNotesAtmosphere,astro:AstroNotesAstro,terrain:AstroNotesTerrain,scanHeights:scanRecordHeights,preferHeights:preferRecordHeight,
 rangeOf:p=>RecordHeight.range(p.eyeHeightRangeAGL),isMountain:aimIsMountain,ensureModels:()=>AstroNotesAssets.ensureModels(),mountainRidge:async(obs,target)=>{const eye=obs.elevation+obs.eyeM,ridge=await aimLookRidge(obs,eye,target,{});
 return ridge?{ridge,cap:aimSummitCap(ridge,obs,eye,target)}:null;},...deps});
}

