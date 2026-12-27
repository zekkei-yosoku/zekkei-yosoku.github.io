// 2026-11-26 trial（段階③）: 重なる日に「地点」の絞り込みを足す（天体・対象と同じ選択画面）。kind ごとの選択の持ち場所。
const OPPORTUNITY_KINDS={bodies:['bodies','allBodies','天体','天体'],targets:['targets','allTargets','対象','対象'],places:['places','allPlaces','地点','地点']};
const opportunityIds=kind=>opportunityFilters[OPPORTUNITY_KINDS[kind][0]]||[],opportunityAll=kind=>!!opportunityFilters[OPPORTUNITY_KINDS[kind][1]];
function opportunityFilterLabel(kind){
 const options=opportunityPickerOptions(kind),all=opportunityAll(kind),ids=opportunityIds(kind),selected=options.filter(([id])=>ids.includes(id));
 if(all)return 'すべて';
 if(!selected.length)return '選び直してください';
 if(selected.length===1)return selected[0][1];
 return kind==='bodies'&&selected.length===2?selected[0][1]+'・'+selected[1][1]:selected.length+OPPORTUNITY_KINDS[kind][3];
}
function opportunityPickerKey(kind){return JSON.stringify([auth?.loginId,accessState.generation,version,favorites,load(),shapeData(),aimTargetList(),auth?.tools,opportunityPickerOptions(kind)]);}
function opportunityOpenPicker(kind,trigger){
 if(!opportunityActive())return;opportunityClosePicker();opportunityNotice='';if(opportunityJob)opportunityDraw(opportunityJob);
 const options=opportunityPickerOptions(kind),ids=opportunityIds(kind),all=opportunityAll(kind);
 const draft=new Set(all?options.map(([id])=>id):ids.filter(id=>options.some(([key])=>key===id))),dialog=opportunityNode('dialog',{id:'recordOpportunityPicker',className:'record-opportunity-picker'}),heading=opportunityNode('h2',{id:'recordOpportunityPickerTitle'},OPPORTUNITY_KINDS[kind][2]),
 close=opportunityNode('button',{type:'button',className:'chip',id:'recordOpportunityPickerClose'},'取消'),header=opportunityNode('div',{className:'record-opportunity-picker-head'});dialog.setAttribute('aria-labelledby',heading.id);header.append(heading,close);
 const search=opportunityNode('input',{type:'search',id:'recordOpportunityPickerSearch',className:'fav-in',placeholder:'対象の名前で検索'});
 search.placeholder=kind==='places'?'地点の名前で検索':'対象の名前で検索';
 search.setAttribute('aria-label',kind==='places'?'地点を名前で検索':'対象を名前で検索');
 search.hidden=kind==='bodies'||options.length<=8;
 const tools=opportunityNode('div',{className:'record-opportunity-picker-tools'}),selectAll=opportunityNode('button',{type:'button',className:'chip',id:'recordOpportunitySelectAll'},'全選択'),clear=opportunityNode('button',{type:'button',className:'chip',id:'recordOpportunityClearAll'},'全解除');
 tools.append(selectAll,clear);
 const list=opportunityNode('div',{className:'record-opportunity-picker-list',id:'recordOpportunityPickerList'}),footer=opportunityNode('div',{className:'record-opportunity-picker-foot'}),count=opportunityNode('span',{className:'tiny',id:'recordOpportunityPickerCount'}),
 apply=opportunityNode('button',{type:'button',className:'chip',id:'recordOpportunityPickerApply'},'適用');count.setAttribute('role','status');footer.append(count,apply);
 const update=()=>{count.textContent=draft.size+' / '+options.length+'件を選択';apply.disabled=!draft.size;selectAll.disabled=!options.length||draft.size===options.length;clear.disabled=!draft.size;};
 const draw=()=>{list.replaceChildren();const query=search.value.trim().normalize('NFKC').toLocaleLowerCase('ja');for(const [id,name]of options){if(query&&!name.normalize('NFKC').toLocaleLowerCase('ja').includes(query))continue;
 const label=opportunityNode('label',{className:'record-opportunity-picker-item'}),input=opportunityNode('input',{type:'checkbox',value:id,checked:draft.has(id)});input.onchange=()=>{if(input.checked)draft.add(id);else draft.delete(id);update();};label.append(input,opportunityNode('span',{},name));
 list.append(label);}if(!list.firstChild)list.append(opportunityNode('p',{className:'tiny'},options.length?(kind==='places'?'該当する地点がありません':'該当する対象がありません'):'選択できる項目がありません'));update();};
 selectAll.onclick=()=>{for(const [id]of options)draft.add(id);draw();};clear.onclick=()=>{draft.clear();draw();};search.oninput=draw;close.onclick=opportunityClosePicker;dialog.addEventListener('cancel',e=>{e.preventDefault();opportunityClosePicker();});
 apply.onclick=()=>{if(!opportunityPicker||opportunityPicker.signature!==opportunityPickerKey(opportunityPicker.kind)||!opportunityActive()){opportunityClosePicker();opportunityNotice='登録内容や利用条件が変わりました。選択を開き直してください。';renderOpportunities();return;
 }const chosen=options.map(([id])=>id).filter(id=>draft.has(id));if(!chosen.length)return;const [idsKey,allKey]=OPPORTUNITY_KINDS[kind],patch={[idsKey]:chosen,[allKey]:chosen.length===options.length};opportunityClosePicker();
 // 撮影地点の一覧の対象の絞り込みへも引き継ぐ（1つならその対象、それ以外はすべて）
 if(kind==='targets'){const next=chosen.length===1?chosen[0]:'';if(next!==recordsTargetFilter){recordsTargetFilter=next;renderRecordsHub();}opportunityTargetSync=recordsTargetFilter;}
 if(Object.entries(patch).every(([key,value])=>JSON.stringify(opportunityFilters[key])===JSON.stringify(value)))return;opportunitySet(patch);};
 dialog.append(header,search,tools,list,footer);opportunityDom.host.append(dialog);opportunityPicker={dialog,trigger,kind,signature:opportunityPickerKey(kind)};trigger.setAttribute('aria-expanded','true');draw();dialog.showModal();
}
function opportunityBuild(){
 const host=el('recordOpportunities');if(!host)return false;opportunityHost=host;
 if(opportunityDom?.host===host&&host.firstChild)return true;
 host.replaceChildren();const controls=opportunityNode('div',{className:'record-opportunity-controls'}),period=opportunityNode('div',{className:'record-opportunity-period'});
 // 2026-11-25 重なる日は開始日から先を日付順に並べる（ユーザー「カレンダーだといつか一覧でわからない」）。日付は開始日を変えるだけ
 const date=opportunityNode('input',{type:'date',id:'recordOpportunityDate',className:'fav-in'}),today=opportunityNode('button',{type:'button',className:'chip'},'今日');
 today.id='recordOpportunityToday';date.setAttribute('aria-label','重なる日を探し始める日付');date.onchange=()=>opportunitySet({date:date.value});
 today.onclick=()=>opportunitySet({date:opportunityDateAt(Date.now())});const dateWrap=opportunityNode('label',{className:'record-opportunity-date'}),dateLabel=opportunityNode('span');dateLabel.setAttribute('aria-hidden','true');dateWrap.append(dateLabel,date);
 period.append(dateWrap,today);
 const filters=opportunityNode('div',{className:'record-opportunity-filters'}),body=opportunityNode('button',{type:'button',id:'recordOpportunityBody',className:'fav-in record-opportunity-select'}),target=opportunityNode('button',{type:'button',id:'recordOpportunityTarget',
 className:'fav-in record-opportunity-select'}),place=opportunityNode('button',{type:'button',id:'recordOpportunityPlace',className:'fav-in record-opportunity-select'});
 for(const [control,label,kind]of [[body,'天体','bodies'],[target,'対象','targets'],[place,'地点','places']]){
 const wrap=opportunityNode('div',{className:'record-opportunity-filter'}),caption=opportunityNode('span',{id:control.id+'Label'},label);
 control.setAttribute('aria-labelledby',caption.id+' '+control.id);
 control.setAttribute('aria-haspopup','dialog');control.setAttribute('aria-expanded','false');control.onclick=()=>opportunityOpenPicker(kind,control);wrap.append(caption,control);filters.append(wrap);}
 const scope=opportunityNode('div',{id:'recordOpportunityScope',className:'record-opportunity-scope',hidden:true}),scopeName=opportunityNode('span',{id:'recordOpportunityScopeName'}),
 scopeClear=opportunityNode('button',{type:'button',id:'recordOpportunityScopeClear',className:'chip'},'すべての地点');
 const scopeBack=opportunityNode('button',{type:'button',id:'recordOpportunityScopeBack'},'戻る');
 scopeBack.dataset.backControl='';
 // 2026-11-25 撮影地点の「重なる日」から来たら、その地点の今日からの一覧を見出し付きで出し、日付の操作は出さない（ユーザー「その記録の地点の一覧が見たい」「日付が邪魔」）
 scopeBack.setAttribute('aria-label','撮影地点へ戻る');scopeBack.onclick=returnFromOpportunityList;
 scopeClear.setAttribute('aria-label','撮影地点の絞り込みを外す');scopeClear.onclick=()=>{opportunitySet({placeId:''});requestAnimationFrame(()=>el('recordOpportunityTarget')?.focus({preventScroll:true}));};scope.append(scopeBack,scopeName,scopeClear);
 const notice=opportunityNode('p',{id:'recordOpportunityNotice',className:'tiny'});notice.setAttribute('role','status');
 const modelNotice=opportunityNode('p',{id:'recordOpportunityModelNotice',className:'tiny',hidden:true},'軌道で拾った候補を、大気差込みで確かめてから確定します');
 const reachNotice=opportunityNode('p',{id:'recordOpportunityReachNotice',className:'tiny',hidden:true});
 const status=opportunityNode('div',{id:'recordOpportunityStatus',className:'tiny'});status.setAttribute('role','status');
 const list=opportunityNode('div',{id:'recordOpportunityList'}),pending=opportunityNode('div',{id:'recordOpportunityPending'}),actions=opportunityNode('div',{className:'record-opportunity-actions'});
 const through=opportunityNode('p',{id:'recordOpportunityThrough',className:'tiny record-opportunity-through'});
 const retry=opportunityNode('button',{type:'button',id:'recordOpportunityRetry',className:'chip',hidden:true},'再試行');
 const more=opportunityNode('button',{type:'button',id:'recordOpportunityMore',className:'chip',hidden:true},'さらに先を探す');
 retry.onclick=()=>{
  const job=opportunityJob;if(!job||!opportunityCurrent(job)||job.scan.state.running)return;
  if(job.displayError){job.displayError=false;opportunityNotice='';opportunityDom.rendered=NaN;opportunityDraw(job);return;}
  opportunityNotice='';
  if(globalThis.AstroNotesOpportunityAir!=='off'&&opportunityAirFailed(job)&&!job.scan.state.failures.length&&!job.scan.state.error){
   for(const [id,result] of job.verify)if(result.state==='unknown')job.verify.delete(id);
   for(const key of job.probeFailures)job.probed.delete(key);
   job.probeFailures.clear();job.airTries.clear();job.verifyRev=(job.verifyRev||0)+1;
   opportunityDraw(job);return;
  }
  if(job.remote&&(!job.scan.state.error||job.scan.state.error.code==='overlap_plan_failed')&&job.scan.retry?.()){opportunityDom.rendered=-1;void opportunityAdvance(job);return;}const end=job.scan.state.end;opportunityCancel();opportunityCache.delete(job.key);
  renderOpportunities(end);
 };
 more.onclick=()=>{
  const job=opportunityJob;if(!job||!opportunityCurrent(job))return;
  if(job.scan.extend(opportunityPageEnd(job.scan.state.through),opportunityPageRows))void opportunityAdvance(job);
 };
 actions.append(retry,more);controls.append(scope,period,filters);host.append(controls,modelNotice,reachNotice,notice,status,list,pending,through,actions);
 opportunityDom={host,period,date,dateLabel,today,body,target,place,scope,scopeName,modelNotice,reachNotice,notice,status,list,pending,through,retry,more,rendered:0,lastDay:null};return true;
}
function opportunitySet(patch){
 if(!opportunityAllowed())return;opportunityClosePicker();
 const date=patch.date??opportunityFilters.date;
 if(!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)||date<'1900-01-01'||date>'2100-12-31'||opportunityDateAt(opportunityBounds(date)[0])!==date){if(opportunityDom)opportunityDom.date.value=opportunityFilters.date;return;}
 opportunityDateChosen=true;opportunityOpenSeq.cancel();opportunityNotice='';opportunityFilters={...opportunityFilters,...patch,date};opportunityCancel();renderOpportunities();
}
// 今日の一覧だけ、終わった候補を「（終了）」としてこれからの候補の後ろへ回す
function opportunityEnded(row,now=Date.now()){
 const at=row.spatialWindow?.toAt??row.event.at;
 return at<now&&S.JstCal.sameDay(at,now);
}
function opportunityRenderRows(box,rows,job,confirmed){
 job.rowRequest={rows,confirmed};if(job.rendering)return;
 job.rendering=true;opportunityDom.host.setAttribute('aria-busy','true');
 const current=()=>opportunityCurrent(job)&&box.isConnected;
 async function flushOpportunityRows(){
  try{while(current()&&job.rowRequest){const request=job.rowRequest;job.rowRequest=null;
   await AstroNotesCandidatePicker.renderRecorded(box,request.rows,null,{current,context:true,rowClass:'record-opportunity-row',last:opportunityEnded,rowId:r=>r.id,heightRows:job.pairs,
    heading:r=>dayText(r.spatialWindow?.fromAt??r.event.at)+(opportunityEnded(r)?'（終了）':'')+(request.confirmed.has(r)?'':job.verify?.get(r.id)?.state==='unknown'?'（大気差未確認）':'（確認中）'),select:r=>openOpportunity(r,job),
    // 地点の一覧では地点名・住所・種類は見出しで分かるので、行は「天体 × 対象」と時刻を主にする
    // 2026-11-25 仰角と通過する部位は1行にまとめて詰める（ユーザー「余白を詰めて」）
    decorate:(button,row)=>{const meta=button.querySelector('[data-candidate-meta]'),passage=button.querySelector('[data-candidate-passage]');if(meta&&passage&&passage.parentElement!==meta)meta.append(passage);
     if(row.body==='moon'&&!button.querySelector('.record-opportunity-moon-time')){
      const clock=button.querySelector('[data-candidate-time]'),stamp=opportunityNode('span',{className:'record-opportunity-moon-time'});
      clock.before(stamp);stamp.append(clock);
      appendCandidateMoon(stamp,row.body,opportunityRowAt(row),row.place,{showPercent:false});
     }
     if(!job.placeMode)return;const title=button.querySelector('[data-candidate-place]'),pair=button.querySelector('[data-candidate-context]');if(title&&pair){title.textContent=pair.textContent;pair.hidden=true;}}
   });
  }}catch(error){if(current()){job.rowRequest=null;job.displayError=true;opportunityNotice='候補の表示を完了できませんでした。再試行してください。';globalThis.AstroNotesErrors?.note('records.opportunity-rows',error);}
  }finally{job.rendering=false;if(current())opportunityDraw(job);}
 }
 void flushOpportunityRows();
}
