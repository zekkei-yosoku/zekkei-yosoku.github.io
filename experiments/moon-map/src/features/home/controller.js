import {$} from '../../ui/presentation-helpers.js';
import {SkyMapUI,almanacDay,place,setAlmanacDay,viewState} from '../../app/browser-state.js';
import {PLACE_PICKERS,almanacPoint} from '../places/controller.js';
import {openPlaceSheet} from '../places/search.js';
import {navigationHistory} from '../../app/navigation.js';
import {afterPagePop,showSheet} from '../../app/overlays.js';
import {accessState,auth,screenAllowed} from '../account/session-and-access.js';
import {loadSkyEventIss,openSkyEventIss} from '../satellites/controller.js';
let almanacTimeline = null, almanacScrub = 'date', almanacDragAt = null, almanacPlayback = null;
// ---------------------------------------------------------------- 画面の行き来
//
// 一覧（全現象×7日）と詳細（1現象・1日）の2画面。同じページにスクロールで
// 並べていたが、表と詳細が混ざって読みにくかった。
// 場所は URL のハッシュに持つので、ブラウザの戻るがそのまま効く。
//   #             → 一覧
//   #/sunset      → 夕焼けの直近の回
//   #/sunset/1756… → 夕焼けの特定の日
// Almanac uses the same upper-limb state and root solver as the existing Moon detail.
// Keep the civil-day interval half open so midnight belongs to exactly one day.
function almanacEvents(body, day, point) {
  const observer = { latitude: point.latitude, longitude: point.longitude, elevation: 0 };
  if (!Number.isFinite(observer.latitude) || Math.abs(observer.latitude)>90 || !Number.isFinite(observer.longitude) || Math.abs(observer.longitude)>180) throw Error('Invalid observer');
  if(body==='venus')return AstroNotesBodies.riseSet('venus',day,AstroNotesHomeTime.addDays(day,1),observer);
  const state = at => AstroNotesAstro[body](at, observer);
  const value = at => { const v=state(at).upperLimbAltitude; if(!Number.isFinite(v))throw Error('Unavailable state');return v; };
  const endDay=AstroNotesHomeTime.addDays(day,1),events=[]; let before=value(day);
  for(let end=day+60000;end<=endDay;end+=60000){
    const after=value(end);
    if((before<0&&after>=0)||(before>=0&&after<0)){
      const at=AstroNotesAstro.findCrossing(value,end-60000,end,{toleranceMs:100});
      if(at!==null&&at>=day&&at<endDay)events.push({at,kind:after>before?'rise':'set',azimuth:state(at).azimuth});
    }
    before=after;
  }
  return events;
}
function renderAlmanac() {
  const p=almanacPoint||place, input=$("almanacDate");
  const T=AstroNotesHomeTime,date=T.date,ruler=()=>T.toRuler(almanacDay);
  // 下のバーは「日付」と「時刻」を切り替える（2026-10-20 ユーザー「せっかく下に日付があるんだから時間に切り替えられるようにしたらいいじゃん」）。
  // 時刻のときは実時刻（ms）、日付のときは日付の目盛り（ruler）で動かす
  // 時刻で日をまたいで描き直す間は、バーを指で動かしている時刻のまま合わせる（描き直した日の同じ時刻へバーが飛ばないように）
  const D=()=>globalThis.AstroNotesAlmanacDashboard,barAt=()=>almanacScrub!=='date'?(almanacDragAt??D()?.at()??Date.now()):ruler();
  const syncClock=()=>{const clock=$("almanacTime"),at=D()?.at();if(clock&&Number.isFinite(at)&&document.activeElement!==clock)clock.value=T.time(at);};
  const lower=T.parse('2020-01-01'), upper=T.parse('2030-12-31');
  const outOfRange=almanacDay<lower||almanacDay>upper;
  setAlmanacDay(Math.max(lower,Math.min(upper,almanacDay)));
  $("almanacRangeNote").hidden=!outOfRange;
  $("almanacRangeNote").textContent=outOfRange?"対応期間は2020〜2030年です。範囲内の最も近い日を表示しました。":"";
  input.value=date(almanacDay);
  if(typeof ToolDateTimeBar!=='undefined'&&typeof AstroNotesScrollTimeline!=='undefined'){
    if(!almanacTimeline){
      const bar=ToolDateTimeBar.decorate({footer:$("almanacFooter"),row:$("almanacDateRow"),date:$("almanacCalendarOpen"),prev:$("almanacPrev"),next:$("almanacNext"),track:$("almanacTrack"),timeId:'almanacTime',moreId:'almanacTimeMore',now:()=>{D()?.today();setAlmanacDay(T.start(Date.now()));
      renderAlmanac();}});
      almanacPlayback=ToolDateTimeBar.playback({row:$("almanacDateRow"),footer:$("almanacFooter"),getAt:()=>D()?.at(),enabled:()=>viewState.almanac, onStart:()=>{almanacTimeline?.stop();D()?.setAt(D()?.at());},onStop:()=>{if(viewState.almanac){D()?.setAt(D()?.at());
      almanacTimeline?.sync(barAt(),almanacScrub);}},setAt:at=>{
        if(at<lower||at>=T.addDays(upper,1)){almanacPlayback.stop(false);return;}
        const day=T.start(at);if(day!==almanacDay){setAlmanacDay(day);renderAlmanac();}D()?.setAt(at,true);syncClock();
        const rulerAt=almanacScrub==='date'?T.toRuler(day)+(at-day)/(T.addDays(day,1)-day)*86400000:at;
        almanacTimeline?.follow(rulerAt,almanacScrub);
      }});
      bar.time.onchange=()=>{const before=D()?.at(),at=T.withTime(before,bar.time.value);if(!Number.isFinite(at)){bar.time.value=Number.isFinite(before)?T.time(before):'';bar.time.setCustomValidity('この日のその時刻は存在しません。別の時刻を選んでください。');bar.time.reportValidity();return;}bar.time.setCustomValidity('');
      D()?.setAt(at);syncClock();};
      bar.time.addEventListener('input',()=>bar.time.setCustomValidity(''));bar.time.addEventListener('blur',syncClock);
      ToolDateTimeBar.details({button:bar.more,getText:()=>{const at=D()?.at();if(!Number.isFinite(at))return '日時を取得できませんでした。';
      const point=almanacPoint||place,body=$('almanacDashboard').dataset.body==='moon'?'moon':'sun',state=AstroNotesAstro[body](at,{latitude:point.latitude,longitude:point.longitude,elevation:0});
      return `${T.date(at).replaceAll('-','/')} ${T.time(at)} ${T.zoneLabel(at)}\n${T.zone()}\n${body==='moon'?'月':'太陽'} 高度 ${state.geometricAltitude.toFixed(1)}°・方位 ${state.azimuth.toFixed(1)}°`;}});
      const homeCalendar=ToolDateTimeBar.calendar({button:$("almanacCalendarOpen"),getAt:ruler,getNow:()=>T.toRuler(Date.now()),setDay:day=>{setAlmanacDay(T.fromRuler(day));renderAlmanac();}});
      ToolDateTimeBar.editor({button:$("almanacCalendarOpen"),time:bar.time,dialog:homeCalendar,beforeOpen:()=>almanacTimeline?.stop()});
      ToolDateTimeBar.trackPointerFocus($("almanacFooter"));
      almanacTimeline=AstroNotesScrollTimeline.mount({root:$("almanacTimeline"),getAt:barAt,getMode:()=>almanacScrub,enabled:()=>viewState.almanac,getObserver:()=>({latitude:(almanacPoint||place).latitude,longitude:(almanacPoint||place).longitude,elevation:0}),sun:(at,o)=>AstroNotesAstro.sun(at,o),
      onChange:at=>{if(almanacScrub!=='date'){const day=T.start(at);if(day<lower||day>upper)return;if(day!==almanacDay){setAlmanacDay(day);almanacDragAt=at;try{renderAlmanac();}finally{almanacDragAt=null;}}D()?.setAt(at);syncClock();return;}const day=T.fromRuler(at);
      const clamped=Math.max(lower,Math.min(upper,day));if(clamped!==almanacDay){setAlmanacDay(clamped);renderAlmanac();
      }},onSettle:()=>almanacTimeline.sync(barAt(),almanacScrub),format:(at,mode)=>mode!=='date'?T.time(at):new Date(at+32400000).toISOString().slice(5,10).replace('-','/'),describe:(at,mode)=>mode!=='date'?ToolDateTimeBar.label(T.toRuler(T.start(at)))+' '+T.time(at):ToolDateTimeBar.label(at)});
      $("almanacScrubMode").onclick=()=>{almanacTimeline.stop();almanacScrub=ToolDateTimeBar.nextMode(almanacScrub);renderAlmanac();};
    }
    ToolDateTimeBar.dateText($("almanacCalendarOpen"),ruler());
    $("almanacCalendarOpen").setAttribute('aria-label',ToolDateTimeBar.label(ruler()));
  }
  $("almanacPlace").textContent=`${p.name}　⌄`;
  $("almanacPlace").setAttribute("aria-label",`撮影地点 ${p.name} を変更`);
  $("almanacDayLabel").textContent=typeof ToolDateTimeBar!=="undefined"?ToolDateTimeBar.label(ruler()):date(almanacDay);
  $("almanacPlace").onclick=()=>openPlaceSheet('almanac');
  $("almanacPrev").disabled=almanacDay<=lower;$("almanacNext").disabled=almanacDay>=upper;
  const move=days=>{setAlmanacDay(T.addDays(almanacDay,days));renderAlmanac();};
  $("almanacPrev").onclick=()=>move(-1);$("almanacNext").onclick=()=>move(1);
  input.onchange=()=>{const n=T.parse(input.value);if(Number.isFinite(n)&&n>=lower&&n<=upper){setAlmanacDay(n);renderAlmanac();}else{input.value=date(almanacDay);}};
  $("almanacMenu")?.setAttribute('aria-current','page');
  const out=$("almanacOutput");out.replaceChildren();
  out.hidden=!!globalThis.AstroNotesAlmanacDashboard;
  const syncBar=()=>{if(typeof almanacTimeline==='undefined'||!almanacTimeline)return;ToolDateTimeBar.modeButton($("almanacScrubMode"),almanacScrub);almanacTimeline.sync(barAt(),almanacScrub);syncClock();};
  if(globalThis.AstroNotesAlmanacDashboard){AstroNotesAlmanacDashboard.render($("almanacDashboard"),almanacDay,p,almanacEvents,AstroNotesAstro,{isActive:()=>viewState.almanac,onLiveDay:()=>{setAlmanacDay(AstroNotesHomeTime.start(Date.now()));renderAlmanac();},onLive:at=>{syncClock();
  if(typeof almanacTimeline!=='undefined'&&almanacScrub!=='date')almanacTimeline?.sync(at,almanacScrub);}});AstroNotesAlmanacDashboard.setAt(AstroNotesAlmanacDashboard.at());syncBar();return;}
  syncBar();
  for(const [body,name] of [['sun','太陽'],['moon','月']]){
    const card=document.createElement('div');card.className='card';
    const heading=document.createElement('h2');heading.style.fontSize='1rem';heading.textContent=name;card.append(heading);
    try{
      const events=almanacEvents(body,almanacDay,p);
      for(const [kind,label] of [['rise',body==='sun'?'日の出':'月の出'],['set',body==='sun'?'日の入':'月の入']]){
        const hits=events.filter(e=>e.kind===kind),row=document.createElement('div');
        row.style.cssText='display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 0;border-top:1px solid var(--line)';
        const title=document.createElement('strong');title.textContent=label;
        const result=document.createElement('span');result.style.fontVariantNumeric='tabular-nums';
        result.textContent=hits.length?hits.map(e=>{const t=T.timeRounded(e.at);return `${t} ・ 方位 ${e.azimuth.toFixed(1)}°`;}).join(' / '):'この日はありません';
        row.append(title,result);card.append(row);
      }
    }catch{
      const message=document.createElement('p');message.textContent='時刻を計算できませんでした。撮影地点と日付を確認してください。';
      const retry=document.createElement('button');retry.type='button';retry.className='chip';retry.textContent='再計算';retry.onclick=renderAlmanac;card.append(message,retry);
    }
    out.append(card);
  }

}

// The event page owns its observation context and loads only while it is open.
const SKY_EVENTS_ROUTE='#/sky-events';
const SKY_EVENT_KINDS=[['all','すべて'],['iss','ISS'],['moon','月'],['planet','惑星'],['meteor','流星群']];
const skyEventState={key:'',point:null,day:null,days:30,kind:'all',status:'idle',data:null,epoch:0,expiresAt:0,refreshTimer:null,
 basePoint:null,customPoint:null,inputDay:null,selectedId:null,list:null,detail:null,returnIntent:null,action:0,detailMessage:''};
function skyEventElement(tag,className,text){const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e;}
function skyEventButton(text,run,className='chip'){const b=skyEventElement('button',className,text);b.type='button';b.onclick=run;return b;}
function skyEventStamp(at){if(!Number.isFinite(at))return '時刻を確認できません';const T=AstroNotesHomeTime;return `${T.date(at).replaceAll('-','/')} ${T.time(at)} ${T.zoneLabel(at)}`;}
function skyEventKind(kind){return SKY_EVENT_KINDS.find(([id])=>id===kind)?.[1]||'天体';}
function skyEventActive(){return location.hash===SKY_EVENTS_ROUTE;}
function skyEventPoint(){return skyEventState.customPoint||skyEventState.basePoint||place;}
function skyEventKey(point,day,days){return JSON.stringify([point?.latitude,point?.longitude,point?.elevation,point?.groundManualM,point?.standAglM,point?.eyeHeightAGL,day,days,auth?.loginId,accessState.generation]);}
function prepareSkyEventsEntry(){
 const s=skyEventState,T=AstroNotesHomeTime;
 s.basePoint=viewState.almanac?almanacPoint:null;s.customPoint=null;
 s.inputDay=viewState.almanac&&almanacDay!==T.start(Date.now())?almanacDay:null;
}
function skyEventIssueText(issue){return typeof issue==='string'?issue:issue?.message||issue?.text||'';}
function skyEventRows(){return (skyEventState.data?.events||[]).filter(e=>skyEventState.kind==='all'||e.kind===skyEventState.kind);}
function skyEventFind(id){return [...(skyEventState.data?.events||[]),...(skyEventState.data?.tonight?.items||[])].find(e=>e.id===id);}
function skyEventTimeRange(item){const T=AstroNotesHomeTime;if(!Number.isFinite(item.at)||!Number.isFinite(item.endAt))return '';const start=T.start(item.at),end=T.start(item.endAt),prefix=day=>day===skyEventState.day?'':day===T.addDays(skyEventState.day,1)?'翌':T.date(day).slice(5).replace('-','/')+' ';return prefix(start)+T.time(item.at)+'〜'+(start===end?'':prefix(end))+T.time(item.endAt);}
function skyEventBounds(day,days){const T=AstroNotesHomeTime,upper=Math.min(T.addDays(T.parse('2030-12-31'),1),Date.UTC(2031,0,1));return {fromMs:Math.max(day,Date.UTC(2020,0,1),T.date(day)===T.date(Date.now())?Date.now():day),toMs:Math.min(T.addDays(day,days),upper)};}
function skyEventExpiry(data,day){
 const T=AstroNotesHomeTime,now=Date.now();let until=now+300000;
 if(T.start(now)===day){
  if(skyEventState.inputDay===null)until=Math.min(until,T.addDays(day,1));
  for(const event of data.events||[]){
   const end=Number.isFinite(event.endAt)?event.endAt:event.at;
   if(end>now)until=Math.min(until,end);
  }
 }
 return until;
}
function skyEventStopRefresh(){if(skyEventState.refreshTimer!==null)clearTimeout(skyEventState.refreshTimer);skyEventState.refreshTimer=null;}
function skyEventScheduleRefresh(){
 const s=skyEventState;
 skyEventStopRefresh();
 if(!skyEventActive()||document.hidden||!['ready','partial'].includes(s.status))return;
 s.refreshTimer=setTimeout(()=>{
  s.refreshTimer=null;
  if(skyEventActive()&&!document.hidden)renderSkyEventsRoute();
 },Math.max(1000,s.expiresAt-Date.now()));
}
function skyEventPage(id,title){
 const dialog=skyEventElement('dialog','sheet sky-events-page');dialog.id=id;dialog.tabIndex=-1;
 const head=skyEventElement('div','sheet-head'),heading=skyEventElement('strong','',title),body=skyEventElement('div','sheet-body');heading.id=id+'Title';dialog.setAttribute('aria-labelledby',heading.id);
 head.append(heading,skyEventButton('閉じる',()=>dialog.close()));dialog.append(head,body);document.body.append(dialog);return {dialog,body,heading};
}
function ensureSkyEventUI(){
 const s=skyEventState;
 if(s.list)return;
 const root=$('skyEventsPage');if(!root)return;
 const T=AstroNotesHomeTime;
 const controls=skyEventElement('div','sky-events-controls');
 const placeButton=skyEventButton('',()=>openPlaceSheet('skyEvents'),'chip');
 placeButton.id='skyEventsPlace';placeButton.setAttribute('aria-haspopup','dialog');
 const dayInput=skyEventElement('input','sky-events-day');
 dayInput.id='skyEventsDay';dayInput.type='date';dayInput.min='2020-01-01';dayInput.max='2030-12-31';
 dayInput.setAttribute('aria-label','観測日');
 dayInput.onchange=()=>{
  const day=T.parse(dayInput.value);
  if(Number.isFinite(day)&&dayInput.value>=dayInput.min&&dayInput.value<=dayInput.max){
   s.inputDay=day===T.start(Date.now())?null:day;renderSkyEventsRoute();
  }else dayInput.value=T.date(s.day);
 };
 controls.append(placeButton,dayInput);
 const tonight=skyEventElement('section','sky-events-section');
 const nightTitle=skyEventElement('h2','','今夜の空'),nightItems=skyEventElement('div','sky-tonight-items');
 nightItems.id='skyTonightItems';tonight.append(nightTitle,nightItems);
 const shows=skyEventElement('section','sky-events-section');
 const heading=skyEventElement('h2','','これからの天体ショー'),filters=skyEventElement('div','sky-events-filters');
 for(const [key,label,options]of [['days','期間',[[7,'1週間'],[30,'1か月'],[90,'3か月']]],['kind','種類',SKY_EVENT_KINDS]]){
  const field=skyEventElement('label','',label),select=document.createElement('select');
  select.id='skyEvents'+(key==='days'?'Period':'Kind');
  for(const [value,name]of options){const option=document.createElement('option');option.value=String(value);option.textContent=name;select.append(option);}
  select.value=String(s[key]);
  select.onchange=()=>{s[key]=key==='days'?Number(select.value):select.value;if(key==='days')renderSkyEventsRoute();else drawSkyEvents();};
  field.append(select);filters.append(field);
 }
 const contextRow=skyEventElement('div','sky-events-context-row');
 const context=skyEventElement('p','sky-events-context'),coverage=skyEventElement('details','sky-events-coverage');
 const coverageLabel=skyEventElement('summary','','収録範囲');
 const status=skyEventElement('p','sky-events-status'),rows=skyEventElement('div','sky-event-rows');
 status.setAttribute('role','status');rows.id='skyEventsList';
 coverage.append(coverageLabel,status);contextRow.append(context,coverage);
 shows.append(heading,filters,contextRow,rows);root.append(controls,tonight,shows);
 s.list={root,placeButton,dayInput,nightTitle,nightItems,heading,context,coverage,coverageLabel,status,rows};
 s.detail=skyEventPage('skyEventDetailPage','天体ショー');
 s.detail.dialog.addEventListener('close',()=>{
  if(skyEventActive()&&!s.detail.dialog.open&&!s.returnIntent)document.scrollingElement.scrollTop=s.detail.listTop;
 });
 PLACE_PICKERS.skyEvents={
  title:'観測地点',custom:()=>s.customPoint,point:skyEventPoint,resetLabel:'初期の観測地点に戻す',
  set:point=>{s.customPoint=point;renderSkyEventsRoute();},
  reset:()=>{s.customPoint=null;renderSkyEventsRoute();}
 };
}
function skyEventRetry(){skyEventState.key='';renderSkyEventsRoute();}
function skyEventEmpty(container){
 const s=skyEventState;
 if(s.status==='loading'||s.status==='idle'){container.append(skyEventElement('p','sky-events-empty','天体ショーを調べています…'));return;}
 if(s.status==='error'){container.append(skyEventElement('p','sky-events-empty','天体ショーを取得できませんでした。'),skyEventButton('再試行',skyEventRetry));return;}
 container.append(skyEventElement('p','sky-events-empty',s.data?.status==='partial'?'取得できた情報には、この条件の天体ショーがありません。':'この期間に該当する天体ショーはありません。'));
}
function skyEventRow(event){
 const b=skyEventButton('',()=>openSkyEventDetail(event.id),'sky-event-row');b.dataset.skyEvent=event.id;
 const meta=skyEventElement('span','sky-event-meta',`${skyEventKind(event.kind)} · ${skyEventStamp(event.at)}`),title=skyEventElement('strong','',event.title),summary=skyEventElement('span','sky-event-summary',event.summary||'');
 b.append(meta,title,summary);return b;
}
function drawSkyEvents(){
 const s=skyEventState,list=s.list;if(!list)return;
 const T=AstroNotesHomeTime,today=T.start(Date.now())===s.day;
 const active=document.activeElement,focused=list.root.contains(active)?active?.dataset?.skyEvent:null;
 list.root.setAttribute('aria-busy',String(s.status==='loading'));
 list.placeButton.textContent=s.point?.name||'観測地点';
 list.placeButton.setAttribute('aria-label',`観測地点 ${list.placeButton.textContent} を変更`);
 const date=T.date(s.day);
 if(list.dayInput.value!==date)list.dayInput.value=date;
 list.nightTitle.textContent=today?'今夜の空':'この日の夜空';
 list.heading.textContent=s.day<T.start(Date.now())?'天体ショー':'これからの天体ショー';
 list.nightItems.replaceChildren();
 const night=s.data?.tonight?.items;
 if(night?.length){
  for(const item of night){
   const row=item.id?skyEventButton('',()=>openSkyEventDetail(item.id),'sky-tonight-item'):skyEventElement('div','sky-tonight-item');
   if(item.id)row.dataset.skyEvent=item.id;
   row.append(skyEventElement('strong','',item.title),skyEventElement('span','sky-tonight-time',skyEventTimeRange(item)),skyEventElement('span','',item.summary||''));
   list.nightItems.append(row);
  }
 }else{
  const loading=s.status==='loading'||s.status==='idle';
  const available=s.data?.tonight&&!s.data.issues?.some(i=>i?.kind==='tonight'||i?.kind==='planet'&&i?.retryable);
  const text=loading?'この地点の空を調べています…':available?'この夜の条件に合う月・惑星はありません。':'この夜の情報を取得できませんでした。';
  list.nightItems.append(skyEventElement('p','sky-events-empty',text));
 }
 const bounds=skyEventBounds(s.day,s.days);
 const capped=bounds.toMs<T.addDays(s.day,s.days);
 list.context.textContent=capped?`${T.date(bounds.toMs-1).replaceAll('-','/')}まで（対応期間の上限）・端末時刻`:'時刻は端末のタイムゾーン';
 list.rows.replaceChildren();
 for(const event of skyEventRows()){
  const end=Number.isFinite(event.endAt)?event.endAt:event.at;
  if(!today||end>Date.now())list.rows.append(skyEventRow(event));
 }
 if(!list.rows.childElementCount)skyEventEmpty(list.rows);
 const issues=(s.data?.issues||[]).map(skyEventIssueText).filter(Boolean);
 const pending=s.status==='loading'&&!!s.data,canRetry=s.data?.issues?.some(i=>i?.retryable===true);
 list.coverage.hidden=!pending&&!issues.length;
 list.coverageLabel.textContent=pending?'取得中':canRetry?'一部未取得':'収録範囲';
 list.status.replaceChildren();
 if(pending)list.status.textContent='取得できた情報から表示しています。残りの情報を確認しています…';
 else if(issues.length){
  list.status.append(document.createTextNode(issues.join(' ')));
  if(canRetry)list.status.append(skyEventButton('再試行',skyEventRetry));
 }
 if(focused)[...list.root.querySelectorAll('[data-sky-event]')].find(el=>el.dataset.skyEvent===focused)?.focus({preventScroll:true});
 if(s.detail.dialog.open)drawSkyEventDetail();
}
function renderSkyEventsRoute(){
 const s=skyEventState;
 if(!skyEventActive()){
  skyEventStopRefresh();
  if(s.status==='loading'){s.epoch++;s.status='idle';}
  const intent=s.returnIntent;
  if(intent){
   if(location.hash===intent.route)intent.entered=true;
   else clearSkyEventReturn(intent);
  }
  return;
 }
 ensureSkyEventUI();if(!s.list)return;
 const point=skyEventPoint(),T=AstroNotesHomeTime;
 const day=Math.max(T.parse('2020-01-01'),Math.min(T.parse('2030-12-31'),s.inputDay??T.start(Date.now())));
 const key=skyEventKey(point,day,s.days),changed=key!==s.key;
 s.point={...point};
 if(changed){s.key=key;s.day=day;s.data=null;s.status='idle';s.epoch++;s.expiresAt=0;s.detailMessage='';}
 else if(['ready','partial'].includes(s.status)&&Date.now()>=s.expiresAt)s.status='idle';
 if(s.status==='idle'){
  skyEventStopRefresh();
  const epoch=++s.epoch,owner=auth?.loginId,generation=accessState.generation;
  s.status='loading';drawSkyEvents();
  const {fromMs,toMs}=skyEventBounds(day,s.days);
  const current=()=>s.epoch===epoch&&s.key===key&&skyEventActive()&&auth?.loginId===owner&&accessState.generation===generation;
  Promise.resolve().then(()=>{
   if(!current())throw Object.assign(Error('Cancelled'),{name:'AbortError'});
   const api=globalThis.AstroNotesAlmanacDashboard?.skyEvents;if(!api)throw Error('Unavailable');
   return api({point:{...point},fromMs,toMs,dayMs:day,isCurrent:current,issProvider:loadSkyEventIss,
    onUpdate:data=>{if(current()&&data&&Array.isArray(data.events)){s.data=data;drawSkyEvents();}}});
  }).then(data=>{
   if(!current())return;
   if(!data||!Array.isArray(data.events)||!['ready','partial','error'].includes(data.status))throw Error('Unavailable');
   s.data=data;s.status=data.status;s.expiresAt=skyEventExpiry(data,day);drawSkyEvents();skyEventScheduleRefresh();
  }).catch(error=>{
   if(!current())return;
   s.status=error?.name==='AbortError'?'idle':s.data?'partial':'error';s.expiresAt=Date.now()+300000;
   if(s.data&&error?.name!=='AbortError')s.data={...s.data,status:'partial',issues:[...(s.data.issues||[]),{message:'一部の情報を取得できませんでした。再試行してください。',retryable:true}]};
   drawSkyEvents();skyEventScheduleRefresh();
  });
 }else{drawSkyEvents();skyEventScheduleRefresh();}
 restoreSkyEventReturn();
}
function openSkyEventDetail(id){
 const s=skyEventState;if(!skyEventFind(id))return;
 s.selectedId=id;s.detailMessage='';s.detail.body.scrollTop=0;drawSkyEventDetail();
 if(!s.detail.dialog.open){
  // A full-screen dialog can pin the document to the top in WebKit.
  s.detail.listTop=document.scrollingElement.scrollTop;
  showSheet(s.detail.dialog);
 }
}
function drawSkyEventDetail(){
 const s=skyEventState,event=skyEventFind(s.selectedId),body=s.detail.body,top=body.scrollTop,focus=body.contains(document.activeElement)?document.activeElement.id:null;body.replaceChildren();
 if(!event){body.append(skyEventElement('p','sky-events-empty',s.status==='loading'?'この地点の情報を更新しています…':'地点や日付が変わりました。全一覧から選び直してください。'));return;}
 body.append(skyEventElement('p','sky-event-meta',skyEventKind(event.kind)),skyEventElement('h1','sky-event-title',event.title),skyEventElement('p','sky-event-lead',event.summary||''));
 const timing=skyEventElement('dl','sky-event-facts');
 for(const[label,value]of [['観測地点',s.point?.name||'選んだ地点'],[event.atLabel||'日時',skyEventStamp(event.at)],...(Number.isFinite(event.endAt)?[['終了',skyEventStamp(event.endAt)]]:[])]){timing.append(skyEventElement('dt','',label),skyEventElement('dd','',value));}body.append(timing);
 if(event.conditions?.length){const section=skyEventElement('section','sky-event-detail-section');section.append(skyEventElement('h2','','観察の条件'));for(const text of event.conditions)section.append(skyEventElement('p','',text));body.append(section);}
 const preview=event.preview;
 if(preview&&['skymap','iss'].includes(preview.kind)&&Number.isFinite(preview.at)){
  const button=skyEventButton('この日時の地図で確認',()=>openSkyEventMap(event),'fav-btn primary sky-event-open');button.id='skyEventOpenMap';body.append(button);
 }
 if(s.detailMessage){const message=skyEventElement('p','sky-events-status',s.detailMessage);message.setAttribute('role','status');body.append(message);}
 if(event.details?.length){const section=skyEventElement('section','sky-event-detail-section');section.append(skyEventElement('h2','','詳しく'));for(const text of event.details)section.append(skyEventElement('p','',text));body.append(section);}
 if(typeof event.source==='string'&&/^https:\/\//.test(event.source)){const a=skyEventElement('a','sky-event-source','出典を確認');a.href=event.source;a.target='_blank';a.rel='noopener noreferrer';body.append(a);}
 body.scrollTop=top;if(focus){const next=document.getElementById(focus);if(body.contains(next))next.focus({preventScroll:true});}
}
function clearSkyEventReturn(intent){
 const s=skyEventState;
 if(s.returnIntent!==intent)return;
 intent.button?.remove();s.returnIntent=null;s.action++;
}
async function openSkyEventMap(event){
 const s=skyEventState,point={...s.point},preview=event.preview;
 if(s.returnIntent)clearSkyEventReturn(s.returnIntent);
 const action=++s.action,owner=auth?.loginId,generation=accessState.generation;
 const intent={action,owner,generation,key:s.key,selectedId:event.id,listTop:s.detail.listTop,
  detailTop:s.detail.body.scrollTop,route:preview.kind==='iss'?'#/iss':'#/explore',button:null,restoring:false,entered:false};
 const current=()=>{
  if(s.action===action&&s.returnIntent===intent&&auth?.loginId===owner&&accessState.generation===generation){
   if(location.hash===intent.route){intent.entered=true;return true;}
   if(skyEventActive()&&s.key===intent.key)return !intent.entered;
  }
  clearSkyEventReturn(intent);return false;
 };
 s.returnIntent=intent;
 s.detail.dialog.close();
 await new Promise(resolve=>afterPagePop(resolve));
 if(!current())return;
 try{
  if(preview.kind==='iss'){if(!await openSkyEventIss({point,at:preview.at,isCurrent:current}))throw Error('Unavailable');}
  else{
   navigationHistory.pushRoute(intent.route);
   if(screenAllowed('skymap')){
    await SkyMapUI.open();if(!current())return;
    if(!SkyMapUI.workspaceHost())throw Error('Unavailable');
    SkyMapUI.setObserver(point);
    const body=$('skyMapBody'),bodyId=preview.body||event.body;
    if(!bodyId||![...body.options].some(o=>o.value===bodyId))throw Error('Unavailable');
    body.value=bodyId;body.dispatchEvent(new Event('change',{bubbles:true}));SkyMapUI.setTime(preview.at);
    const selection=SkyMapUI.selectionState();
    if(!selection||selection.body!==bodyId||selection.at!==preview.at||selection.observer?.latitude!==point.latitude||selection.observer?.longitude!==point.longitude)throw Error('Unavailable');
   }
  }
  if(!current())return;
  const issMap=preview.kind==='iss',permitted=screenAllowed(issMap?'iss':'skymap');
  const back=skyEventButton('天体ショーに戻る',()=>{if(current())navigationHistory.goBack();},permitted?'chip sky-events-return':'chip sky-events-access-return');
  back.id='skyEventMapReturn';intent.button=back;
  const host=issMap?(permitted?'issMapBox':'issAccess'):(permitted?'skyMapView':'skyMapAccess');
  $(host).append(back);
 }catch{
  if(!current())return;
  s.detailMessage='地図を開けませんでした。もう一度お試しください。';
  if(!skyEventActive())navigationHistory.goBack();
  else{intent.entered=true;restoreSkyEventReturn();}
 }
}
function restoreSkyEventReturn(){
 const s=skyEventState,intent=s.returnIntent;
 if(!intent?.entered||intent.restoring||!skyEventActive())return;
 if(intent.owner!==auth?.loginId||intent.generation!==accessState.generation||intent.key!==s.key){
  clearSkyEventReturn(intent);return;
 }
 intent.restoring=true;intent.button?.remove();
 requestAnimationFrame(()=>{
  if(s.returnIntent!==intent||!skyEventActive())return;
  s.returnIntent=null;s.selectedId=intent.selectedId;
  s.detail.listTop=intent.listTop;
  document.scrollingElement.scrollTop=intent.listTop;
  drawSkyEventDetail();showSheet(s.detail.dialog);s.detail.body.scrollTop=intent.detailTop;
 });
}
if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{
 if(document.hidden){skyEventStopRefresh();return;}
 if(viewState.almanac)globalThis.AstroNotesAlmanacDashboard?.refresh();
 if(skyEventActive())renderSkyEventsRoute();
});
function openSkyRating(){try{sessionStorage.setItem("astronotes.rating.return",location.pathname+location.hash.split("?")[0]);}catch{/* 保存できない端末では覚えないだけ */}location.href="sky-rating.html";}
document.querySelector("#skyRatingInvite a").onclick=e=>{e.preventDefault();openSkyRating();};
export {almanacPlayback,almanacTimeline,prepareSkyEventsEntry,renderAlmanac,renderSkyEventsRoute};
