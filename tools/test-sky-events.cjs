// Trial Home sky events: shared pages, intermediate/failed data, stale jobs and
// point/time handoff. All external astronomy/weather requests are blocked.
require('./no-open-meteo.cjs');
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.SKY_EVENTS_BASE||'http://127.0.0.1:9006/trial/';
const out=process.env.SKY_EVENTS_OUT||'/tmp/astronotes-sky-events';fs.mkdirSync(out,{recursive:true});
const engines=(process.env.SKY_EVENTS_ENGINES||'chrome,webkit').split(',');
const widths=(process.env.SKY_EVENTS_WIDTHS||'320,390').split(',').map(Number);
const tools=['records','tower','diamond','pearl','skymap','multiscene','iss'];
const POINT={name:'イベント確認地点',latitude:35.6812,longitude:139.7671,groundManualM:30,standAglM:1.5};
const AT=Date.parse('2026-12-14T19:30:00+09:00');
const fixture={status:'ready',events:[
 {id:'moon-test',kind:'moon',title:'満月',at:AT,atLabel:'満ち欠けの瞬間',summary:'月相の瞬間と観察時刻は別です。',details:['月の出を確認して観察します。'],conditions:['空が晴れていること。'],body:'moon',preview:{kind:'skymap',body:'moon',at:AT},source:'https://www.nao.ac.jp/'},
 {id:'iss-test',kind:'iss',title:'ISSの通過',at:AT+3600000,endAt:AT+3900000,summary:'西から東へ。',details:['日照と暗さの条件を満たす区間。'],conditions:['雲と周囲の遮りは未確認。'],preview:{kind:'iss',at:AT+3600000}},
 {id:'planet-test',kind:'planet',title:'月と木星の接近',at:AT+86400000,atLabel:'観察の目安',summary:'月と木星を同じ空で。',details:[],conditions:[],body:'jupiter',preview:{kind:'skymap',body:'jupiter',at:AT+86400000}},
 {id:'meteor-test',kind:'meteor',title:'ふたご座流星群',at:AT+172800000,atLabel:'活動の極大予想',summary:'暗い空が観察に適します。',details:['活動の極大と当地の観察時間を区別。'],conditions:['市街地の灯りから離れた場所。']}
],tonight:{items:[{title:'月',summary:'月の出 18:10'},{title:'惑星',summary:'木星・土星が空にあります。'},{title:'暗い時間',summary:'18:00〜翌05:00'}]},issues:[]};
async function setup(browser,width){
 const context=await browser.newContext({viewport:{width,height:844},hasTouch:true,locale:'ja-JP',timezoneId:'Asia/Tokyo',colorScheme:'dark',reducedMotion:'reduce'});
 await context.addInitScript(tools=>sessionStorage.setItem('sorami.token',JSON.stringify({token:'synthetic-sky-events',loginId:'sky-events',tools})),tools);
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(/zekkei-api|localhost:8787/.test(u.origin))return r.fulfill({json:{allowed:true,tool:'skymap',loginId:'sky-events',tools,favorites:[],sightings:[],records:[],rev:1}});if(u.hostname!=='127.0.0.1'&&u.hostname!=='localhost')return r.abort();return r.continue();});
 const page=await context.newPage();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'index.html#/explore');await page.waitForFunction(()=>typeof SkyMapUI==='object'&&typeof startupSessionReady!=='undefined');
 await page.evaluate(async({point,fixture})=>{await startupSessionReady;await AstroNotesAssets.ensureModels();groundAt=async()=>30;aimBuildingDays=async()=>[];await SkyMapUI.open();
  SkyMapUI.setTarget('skytree');
  globalThis.__skyFixture=fixture;globalThis.__skyCalls=[];
  AstroNotesAlmanacDashboard.skyEvents=async args=>{__skyCalls.push({point:args.point,fromMs:args.fromMs,toMs:args.toMs,dayMs:args.dayMs});args.onUpdate({...__skyFixture,status:'partial',events:__skyFixture.events.filter(e=>e.kind!=='iss')});await new Promise(r=>setTimeout(r,250));return structuredClone(__skyFixture);};
  PLACE_PICKERS.almanac.set(point);setAlmanacDay(AstroNotesHomeTime.start(Date.parse('2026-12-14T12:00:00+09:00')));navigationHistory.pushRoute('#/almanac');
 },{point:POINT,fixture});
 await page.locator('#skyEventsHome').waitFor();await page.waitForFunction(()=>skyEventState.status==='ready');
 return {page,context,errors};
}
async function pageBack(page,id){await page.locator('#'+id+' .page-back').click();await page.locator('#'+id).waitFor({state:'hidden'});await page.waitForFunction(()=>!pagePop.n);}
(async()=>{const results=[];
 for(const engine of engines){const browser=await(engine==='webkit'?webkit:chromium).launch(engine==='chrome'?{channel:'chrome',headless:true}:{headless:true});
 try{for(const width of widths){const{page,context,errors}=await setup(browser,width);try{
  assert.equal(await page.locator('#skyEventsUpcoming [data-sky-event]').count(),3);
  assert.equal(await page.locator('#skyTonightItems .sky-tonight-item').count(),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:out+'/'+engine+'-'+width+'-home.png'});
  await page.locator('#skyEventsHome').getByRole('button',{name:'すべて見る'}).click();await page.locator('#skyEventsPage[open]').waitFor();
  assert.equal(await page.locator('#skyEventsList [data-sky-event]').count(),4);
  for(const kind of ['iss','moon','planet','meteor']){await page.locator('#skyEventsKind').selectOption(kind);assert.equal(await page.locator('#skyEventsList [data-sky-event]').count(),1);}
  await page.locator('#skyEventsKind').selectOption('all');
  for(const days of [7,30,90]){await page.locator('#skyEventsPeriod').selectOption(String(days));await page.waitForFunction(()=>skyEventState.status==='ready');const call=await page.evaluate(()=>__skyCalls.at(-1));assert.equal((call.toMs-call.dayMs)/86400000,days);}
  const listScroll=await page.evaluate(()=>{const s=skyEventState;s.data.events.push(...Array.from({length:12},(_,i)=>({...s.data.events[0],id:'extra-'+i})));drawSkyEvents();s.list.body.scrollTop=200;const before=s.list.body.scrollTop;drawSkyEvents();return {before,after:s.list.body.scrollTop};});assert(listScroll.before>0);assert.equal(listScroll.after,listScroll.before);
  await page.locator('#skyEventsList [data-sky-event="moon-test"]').click();await page.locator('#skyEventDetailPage[open]').waitFor();
  assert.match(await page.locator('#skyEventDetailPage').innerText(),/満ち欠けの瞬間/);
  await page.screenshot({path:out+'/'+engine+'-'+width+'-detail.png'});
  assert.equal(await page.locator('#skyEventDetailPage').evaluate(e=>e.scrollWidth>e.clientWidth),false);
  const detailScroll=await page.evaluate(()=>{const s=skyEventState,e=skyEventFind(s.selectedId);e.details=Array.from({length:30},()=> '観察時刻に合わせて周囲の空を確認します。');drawSkyEventDetail();s.detail.body.scrollTop=240;const before=s.detail.body.scrollTop;drawSkyEvents();return {before,after:s.detail.body.scrollTop};});assert(detailScroll.before>0);assert.equal(detailScroll.after,detailScroll.before);
  await pageBack(page,'skyEventDetailPage');assert(await page.locator('#skyEventsPage').isVisible());
  await page.locator('#skyEventsList [data-sky-event="moon-test"]').click();await page.locator('#skyEventOpenMap').click();
  await page.locator('#skyEventMapReturn').waitFor();
  const selected=await page.evaluate(()=>{const s=SkyMapUI.selectionState();return {body:s.body,at:s.at,target:s.target.id,latitude:s.observer.latitude,longitude:s.observer.longitude};});
  assert.deepEqual(selected,{body:'moon',at:AT,target:'skytree',latitude:POINT.latitude,longitude:POINT.longitude});
  await page.locator('#skyMapIn').click({trial:true});await page.locator('#skyMapOut').click({trial:true});await page.locator('#mapWsTitle').click({trial:true});await page.locator('#skyMapCalendarOpen').click({trial:true});
  await page.screenshot({path:out+'/'+engine+'-'+width+'-map.png'});
  await page.locator('#skyEventMapReturn').click();await page.locator('#skyEventDetailPage[open]').waitFor();
  assert.equal(await page.locator('#skyEventsPeriod').inputValue(),'90');assert.equal(await page.locator('#skyEventsKind').inputValue(),'all');
  await pageBack(page,'skyEventDetailPage');await pageBack(page,'skyEventsPage');
  // A later map-open completion must never undo a new route chosen by the user.
  await page.evaluate(()=>{globalThis.__mapOpenOriginal=SkyMapUI.open;globalThis.__backOriginal=navigationHistory.goBack;globalThis.__lateBackCalls=0;const pending=new Promise(resolve=>{globalThis.__releaseMap=resolve;});SkyMapUI.open=()=>pending;navigationHistory.goBack=()=>{__lateBackCalls++;return __backOriginal();};});
  await page.locator('#skyEventsUpcoming [data-sky-event="moon-test"]').click();await page.locator('#skyEventOpenMap').click();await page.waitForFunction(()=>location.hash==='#/explore');
  await page.evaluate(async()=>{navigationHistory.pushRoute('#/iss');__releaseMap();await new Promise(resolve=>setTimeout(resolve,0));});
  assert.equal(await page.evaluate(()=>location.hash),'#/iss');assert.equal(await page.evaluate(()=>__lateBackCalls),0);
  await page.evaluate(()=>{SkyMapUI.open=__mapOpenOriginal;navigationHistory.goBack=__backOriginal;navigationHistory.pushRoute('#/almanac');});await page.waitForFunction(()=>skyEventState.status==='ready');
  // ISS handoff uses the same action contract; its propagation is tested in the provider tests.
  await page.evaluate(()=>{globalThis.__issOpenOriginal=openSkyEventIss;openSkyEventIss=async args=>{globalThis.__issOpened={point:args.point,at:args.at,current:args.isCurrent()};navigationHistory.pushRoute('#/iss');return true;};});
  await page.locator('#skyEventsUpcoming [data-sky-event="iss-test"]').click();await page.locator('#skyEventOpenMap').click();await page.locator('#skyEventMapReturn').waitFor();
  await page.screenshot({path:out+'/'+engine+'-'+width+'-iss.png'});
  for(const id of ['issSatButton','issMoon','issIn','issOut','issDate'])await page.locator('#'+id).click({trial:true});
  assert.deepEqual(await page.evaluate(()=>__issOpened),{point:POINT,at:AT+3600000,current:true});await page.locator('#skyEventMapReturn').click();await page.locator('#skyEventDetailPage[open]').waitFor();await pageBack(page,'skyEventDetailPage');
  await page.evaluate(()=>{openSkyEventIss=__issOpenOriginal;AstroNotesAlmanacDashboard.skyEvents=async()=>({status:'ready',events:[],tonight:{items:[]},issues:[]});skyEventRetry();});
  await page.waitForFunction(()=>skyEventState.status==='ready');assert.match(await page.locator('#skyEventsUpcoming').innerText(),/この期間に該当する/);
  await page.evaluate(()=>{AstroNotesAlmanacDashboard.skyEvents=async()=>{throw Error('Synthetic fetch failure');};skyEventRetry();});await page.waitForFunction(()=>skyEventState.status==='error');
  assert.match(await page.locator('#skyEventsUpcoming').innerText(),/取得できませんでした/);assert.equal(await page.locator('#skyEventsUpcoming').getByRole('button',{name:'再試行'}).count(),1);
  await page.evaluate(()=>{AstroNotesAlmanacDashboard.skyEvents=async()=>({status:'partial',events:[],tonight:{items:[]},issues:[{kind:'meteor',message:'収録期間外です。',retryable:false}]});skyEventRetry();});await page.waitForFunction(()=>skyEventState.status==='partial');
  await page.locator('#skyEventsHome').getByRole('button',{name:'すべて見る'}).click();assert.equal(await page.locator('#skyEventsPage').getByRole('button',{name:'再試行'}).count(),0);assert.match(await page.locator('#skyEventsList').innerText(),/取得できた情報/);await pageBack(page,'skyEventsPage');
  // A cancelled point/date request may finish after the new request. Neither final nor intermediate data may win.
  await page.evaluate(()=>{globalThis.__skyPending=[];AstroNotesAlmanacDashboard.skyEvents=args=>new Promise(resolve=>__skyPending.push({args,resolve}));PLACE_PICKERS.almanac.set({name:'古い地点',latitude:35,longitude:139});});
  await page.waitForFunction(()=>__skyPending.length===1);
  await page.evaluate(()=>PLACE_PICKERS.almanac.set({name:'新しい地点',latitude:36,longitude:140}));await page.waitForFunction(()=>__skyPending.length===2);
  await page.evaluate(()=>{const fresh={...__skyFixture,events:[{...__skyFixture.events[0],id:'fresh',title:'新しい地点の月'}]};__skyPending[1].resolve(fresh);});await page.waitForFunction(()=>skyEventState.status==='ready');
  await page.evaluate(()=>{const stale={...__skyFixture,events:[{...__skyFixture.events[0],id:'stale',title:'古い地点の月'}]};__skyPending[0].args.onUpdate(stale);__skyPending[0].resolve(stale);});
  assert.match(await page.locator('#skyEventsUpcoming').innerText(),/新しい地点の月/);assert.doesNotMatch(await page.locator('#skyEventsUpcoming').innerText(),/古い地点の月/);
  await page.evaluate(()=>{const T=AstroNotesHomeTime,day=T.start(Date.now());globalThis.__expiryCalls=[];AstroNotesAlmanacDashboard.skyEvents=async args=>{__expiryCalls.push({fromMs:args.fromMs,toMs:args.toMs});return {...__skyFixture,events:[{...__skyFixture.events[1],id:'expired',title:'終了したISS',at:Date.now()-120000,endAt:Date.now()-1000},{...__skyFixture.events[0],id:'future',title:'これからの月',at:Date.now()+3600000}],tonight:{items:[{id:'overnight',kind:'moon',title:'月',at:T.atHour(T.addDays(day,1),0)+39*60000,endAt:T.atHour(T.addDays(day,1),6)+4*60000,summary:'翌朝の月'}]}};};setAlmanacDay(day);renderAlmanac();});
  await page.waitForFunction(()=>skyEventState.status==='ready');assert.doesNotMatch(await page.locator('#skyEventsUpcoming').innerText(),/終了したISS/);assert.match(await page.locator('#skyTonightItems').innerText(),/翌00:39〜06:04/);
  const callsBefore=await page.evaluate(()=>__expiryCalls.length);await page.evaluate(()=>{skyEventState.expiresAt=Date.now()-1;document.dispatchEvent(new Event('visibilitychange'));});await page.waitForFunction(n=>__expiryCalls.length>n,callsBefore);await page.waitForFunction(()=>skyEventState.status==='ready');
  const timerCalls=await page.evaluate(()=>__expiryCalls.length);await page.evaluate(()=>{skyEventState.expiresAt=Date.now()+10;skyEventScheduleRefresh();});await page.waitForFunction(n=>__expiryCalls.length>n,timerCalls);await page.waitForFunction(()=>skyEventState.status==='ready');
  await page.evaluate(()=>{setAlmanacDay(AstroNotesHomeTime.addDays(AstroNotesHomeTime.start(Date.now()),-1));renderAlmanac();});await page.waitForFunction(()=>skyEventState.status==='ready');assert.match(await page.locator('#skyEventsUpcoming').innerText(),/終了したISS/);
  await page.evaluate(()=>{setAlmanacDay(AstroNotesHomeTime.parse('2030-12-31'));renderAlmanac();});await page.waitForFunction(()=>skyEventState.status==='ready');assert((await page.evaluate(()=>__expiryCalls.at(-1).toMs))<=Date.UTC(2031,0,1));
  await page.locator('#skyEventsHome').getByRole('button',{name:'すべて見る'}).click();assert.match(await page.locator('#skyEventsPage .sky-events-context').innerText(),/対応期間の上限/);await pageBack(page,'skyEventsPage');
  assert.deepEqual(errors,[]);results.push({engine,width,home:3,kinds:4,periods:[7,30,90],handoff:true,return:true,missing:true,stale:true,expiry:true,upperBound:true,overnight:true});
 }finally{await context.close();}}}finally{await browser.close();}}
 fs.writeFileSync(out+'/results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
