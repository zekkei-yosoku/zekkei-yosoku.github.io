// Dedicated sky-events route: navigation/state contracts only. These synthetic
// fixtures do not establish Home density; the release also needs real-data images.
require('./no-open-meteo.cjs');
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.SKY_EVENTS_BASE||'http://127.0.0.1:9006/trial/';
const out=process.env.SKY_EVENTS_OUT||'/tmp/astronotes-sky-events';fs.mkdirSync(out,{recursive:true});
const engines=(process.env.SKY_EVENTS_ENGINES||'chrome,webkit').split(',');
const widths=(process.env.SKY_EVENTS_WIDTHS||'320,390').split(',').map(Number);
const tools=['records','tower','diamond','pearl','skymap','multiscene','iss'];
const POINT={name:'イベント確認地点',latitude:35.6812,longitude:139.7671,groundManualM:30,standAglM:1.5};
const DAY='2026-12-14',AT=Date.parse(DAY+'T19:30:00+09:00');
const fixture={status:'ready',events:[
 {id:'moon-test',kind:'moon',title:'満月',at:AT,atLabel:'満ち欠けの瞬間',summary:'月相の瞬間と観察時刻は別です。',details:['月の出を確認して観察します。'],conditions:['空が晴れていること。'],body:'moon',preview:{kind:'skymap',body:'moon',at:AT},source:'https://www.nao.ac.jp/'},
 {id:'iss-test',kind:'iss',title:'ISSの通過',at:AT+3600000,endAt:AT+3900000,summary:'西から東へ。',details:['日照と暗さの条件を満たす区間。'],conditions:['雲と周囲の遮りは未確認。'],preview:{kind:'iss',at:AT+3600000}},
 {id:'planet-test',kind:'planet',title:'月と木星の接近',at:AT+86400000,atLabel:'観察の目安',summary:'月と木星を同じ空で。',details:[],conditions:[],body:'jupiter',preview:{kind:'skymap',body:'jupiter',at:AT+86400000}},
 {id:'meteor-test',kind:'meteor',title:'ふたご座流星群',at:AT+172800000,atLabel:'活動の極大予想',summary:'暗い空が観察に適します。',details:['活動の極大と当地の観察時間を区別。'],conditions:['市街地の灯りから離れた場所。']}
],tonight:{items:[['saturn','土星'],['jupiter','木星'],['mars','火星'],['moon','月'],['venus','金星']].map(([body,title],i)=>({id:'tonight-'+body,kind:body==='moon'?'moon':'planet',body,title,at:AT+i*3600000,endAt:AT+(i+1)*3600000,summary:'南の空に見えます。',details:['観察時刻の目安です。'],conditions:['雲は未確認。'],preview:{kind:'skymap',body,at:AT+i*3600000}}))},issues:[]};

async function setup(browser,width,authorized=true){
 const context=await browser.newContext({viewport:{width,height:844},hasTouch:true,locale:'ja-JP',timezoneId:'Asia/Tokyo',colorScheme:'dark',reducedMotion:'reduce'});
 await context.addInitScript(({tools,authorized})=>{
  if(authorized)sessionStorage.setItem('sorami.token',JSON.stringify({token:'synthetic-sky-events',loginId:'sky-events',tools}));
  globalThis.__initialSkyModelCalls=0;let api;
  Object.defineProperty(globalThis,'AstroNotesAlmanacDashboard',{configurable:true,get:()=>api,set:value=>{api=value;if(typeof value?.skyEvents==='function'){const original=value.skyEvents;value.skyEvents=function(...args){__initialSkyModelCalls++;return original.apply(this,args);};}}});
 },{tools,authorized});
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(/zekkei-api|localhost:8787/.test(u.origin))return r.fulfill({json:{allowed:true,tool:'skymap',loginId:'sky-events',tools,favorites:[],sightings:[],records:[],rev:1}});if(!['127.0.0.1','localhost'].includes(u.hostname))return r.abort();return r.continue();});
 const page=await context.newPage();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-12-01T10:00:00+09:00')});
 await page.goto(base+'index.html#/almanac');await page.waitForFunction(()=>typeof SkyMapUI==='object'&&typeof startupSessionReady!=='undefined');
 await page.evaluate(async({point,fixture,day,authorized})=>{
  await startupSessionReady;await AstroNotesAssets.ensureModels();groundAt=async()=>30;aimBuildingDays=async()=>[];
  globalThis.__skyFixture=fixture;globalThis.__skyCalls=[];
  globalThis.__restoreSkyFixture=()=>{AstroNotesAlmanacDashboard.skyEvents=async args=>{
   __skyCalls.push({point:args.point,fromMs:args.fromMs,toMs:args.toMs,dayMs:args.dayMs});
   args.onUpdate?.({...__skyFixture,status:'partial',events:__skyFixture.events.filter(e=>e.kind!=='iss')});
   await new Promise(r=>setTimeout(r,100));return structuredClone(__skyFixture);
  };};__restoreSkyFixture();
  if(authorized){navigationHistory.pushRoute('#/explore');await SkyMapUI.open();SkyMapUI.setTarget('skytree');navigationHistory.pushRoute('#/almanac');}
  PLACE_PICKERS.almanac.set(point);setAlmanacDay(AstroNotesHomeTime.parse(day));renderAlmanac();
 },{point:POINT,fixture,day:DAY,authorized});
 await page.locator('#almanacDashboard .alm-switch').waitFor();
 assert.equal(await page.evaluate(()=>__initialSkyModelCalls),0,'Home must not start the real event model');
 assert.equal(await page.evaluate(()=>__skyCalls.length),0,'Home must not start the fixture model either');
 assert.equal(await page.locator('#skyEventsHome,#skyEventsUpcoming').count(),0);
 return {page,context,errors};
}
async function openEvents(page){
 await page.locator(await page.evaluate(()=>location.hash==='#/explore')?'#mapWsMenuButton':'#toolsButton').click();await page.locator('#skyEventsMenu').click();
 await page.waitForFunction(()=>location.hash==='#/sky-events');await page.locator('#skyEventsPage').waitFor();
 assert.equal(await page.locator('#skyEventsPage').evaluate(e=>e.tagName),'SECTION');
 await ready(page);
}
async function ready(page){await page.waitForFunction(()=>skyEventState.status==='ready');}
async function detailBack(page){await page.locator('#skyEventDetailPage .page-back').click();await page.locator('#skyEventDetailPage').waitFor({state:'hidden'});await page.waitForFunction(()=>!pagePop.n);}
async function routeBack(page,hash){await page.locator('#backLink').click();await page.waitForFunction(hash=>location.hash===hash,hash);}
async function setDay(page,day){await page.locator('#skyEventsDay').fill(day);await page.locator('#skyEventsDay').dispatchEvent('change');await ready(page);}
async function openDetail(page,id){await page.locator('#skyEventsList [data-sky-event="'+id+'"]').click();await page.locator('#skyEventDetailPage[open]').waitFor();}
async function mapBack(page){await page.locator('#skyEventMapReturn').click();await page.waitForFunction(()=>location.hash==='#/sky-events');await page.locator('#skyEventDetailPage[open]').waitFor();}
async function installIssStub(page){await page.evaluate(()=>{globalThis.__issOpenOriginal=openSkyEventIss;openSkyEventIss=async args=>{globalThis.__issOpened={point:args.point,at:args.at,current:args.isCurrent()};navigationHistory.pushRoute('#/iss');return true;};});}

(async()=>{const results=[];const record=result=>{results.push(result);fs.writeFileSync(out+'/results.json',JSON.stringify(results,null,2));console.log('PASS',result.engine,result.width||'guest');};
 for(const engine of engines){const browser=await(engine==='webkit'?webkit:chromium).launch(engine==='chrome'?{channel:'chrome',headless:true}:{headless:true});
 try{for(const width of widths){const{page,context,errors}=await setup(browser,width);try{
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert((await page.locator('#almanacDashboard .alm-hero').boundingBox()).y<400,'Home hero must remain near the top');
  await page.screenshot({path:out+'/'+engine+'-'+width+'-home.png'});
  await openEvents(page);
  assert.equal(await page.locator('#skyEventsDay').inputValue(),DAY);
  assert.deepEqual(await page.evaluate(()=>({latitude:skyEventState.point.latitude,longitude:skyEventState.point.longitude})),{latitude:POINT.latitude,longitude:POINT.longitude});
  assert.equal(await page.locator('#skyEventsList [data-sky-event]').count(),4);
  for(const item of fixture.tonight.items)assert.equal(await page.locator('#skyTonightItems').getByText(item.title,{exact:true}).count(),1);
  await page.screenshot({path:out+'/'+engine+'-'+width+'-events.png'});
  for(const kind of ['iss','moon','planet','meteor']){await page.locator('#skyEventsKind').selectOption(kind);assert.equal(await page.locator('#skyEventsList [data-sky-event]').count(),1);}
  await page.locator('#skyEventsKind').selectOption('all');
  for(const days of [7,30,90]){await page.locator('#skyEventsPeriod').selectOption(String(days));await ready(page);const call=await page.evaluate(()=>__skyCalls.at(-1));assert.equal((call.toMs-call.dayMs)/86400000,days);}
  await setDay(page,'2026-12-15');assert.equal(await page.evaluate(()=>AstroNotesHomeTime.date(almanacDay)),DAY,'Dedicated date must not mutate Home');await setDay(page,DAY);
  await page.evaluate(()=>PLACE_PICKERS.skyEvents.set({name:'別の観測地点',latitude:36,longitude:140}));await ready(page);
  assert.equal(await page.evaluate(()=>__skyCalls.at(-1).point.latitude),36);assert.equal(await page.evaluate(()=>almanacPoint.latitude),POINT.latitude);
  await page.evaluate(p=>PLACE_PICKERS.skyEvents.set(p),POINT);await ready(page);

  // The normal page owns window scroll; only the detail owns dialog-body scroll.
  const listScroll=await page.evaluate(async()=>{const s=skyEventState;s.data.events.push(...Array.from({length:12},(_,i)=>({...s.data.events[0],id:'extra-'+i})));drawSkyEvents();window.scrollTo(0,250);await new Promise(requestAnimationFrame);const before=scrollY;drawSkyEvents();return {before,after:scrollY};});assert(listScroll.before>0);assert.equal(listScroll.after,listScroll.before);
  await openDetail(page,'moon-test');assert.match(await page.locator('#skyEventDetailPage').innerText(),/満ち欠けの瞬間/);
  await page.screenshot({path:out+'/'+engine+'-'+width+'-detail.png'});
  const detailScroll=await page.evaluate(()=>{const s=skyEventState;skyEventFind(s.selectedId).details=Array.from({length:30},()=> '観察時刻に合わせて周囲の空を確認します。');drawSkyEvents();s.detail.body.scrollTop=240;const before=s.detail.body.scrollTop;drawSkyEvents();return {before,after:s.detail.body.scrollTop};});assert(detailScroll.before>0);assert.equal(detailScroll.after,detailScroll.before);
  await detailBack(page);await page.locator('#skyEventsList [data-sky-event="moon-test"]').scrollIntoViewIfNeeded();const beforeMapScroll=await page.evaluate(()=>scrollY);await openDetail(page,'moon-test');
  await page.locator('#skyEventOpenMap').click();await page.locator('#skyEventMapReturn').waitFor();
  assert.deepEqual(await page.evaluate(()=>{const s=SkyMapUI.selectionState();return {body:s.body,at:s.at,target:s.target.id,latitude:s.observer.latitude,longitude:s.observer.longitude};}),{body:'moon',at:AT,target:'skytree',latitude:POINT.latitude,longitude:POINT.longitude});
  for(const id of ['skyMapIn','skyMapOut','mapWsTitle','skyMapCalendarOpen'])await page.locator('#'+id).click({trial:true});
  await page.screenshot({path:out+'/'+engine+'-'+width+'-map.png'});
  await mapBack(page);assert.equal(await page.locator('#skyEventsPeriod').inputValue(),'90');assert.equal(await page.locator('#skyEventsKind').inputValue(),'all');assert.equal(await page.locator('#skyEventsDay').inputValue(),DAY);
  await detailBack(page);assert.equal(await page.evaluate(()=>scrollY),beforeMapScroll);await routeBack(page,'#/almanac');
  const callsOnHome=await page.evaluate(()=>__skyCalls.length);await page.evaluate(()=>{renderAlmanac();document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await page.evaluate(()=>__skyCalls.length),callsOnHome);

  // Enter from the same destination tool. Returning from its event must still
  // visit the events route, then return to the original tool (never force Home).
  await installIssStub(page);
  for(const [origin,id]of [['#/explore','moon-test'],['#/iss','iss-test']]){
   await page.evaluate(origin=>navigationHistory.pushRoute(origin),origin);await openEvents(page);
   assert.deepEqual(await page.evaluate(()=>({point:[skyEventState.point.latitude,skyEventState.point.longitude],day:skyEventState.day})),await page.evaluate(()=>({point:[place.latitude,place.longitude],day:AstroNotesHomeTime.start(Date.now())})));
   await openDetail(page,id);await page.locator('#skyEventOpenMap').click();await page.locator('#skyEventMapReturn').waitFor();
   if(id==='iss-test'){await page.screenshot({path:out+'/'+engine+'-'+width+'-iss.png'});for(const control of ['issSatButton','issMoon','issIn','issOut','issDate'])await page.locator('#'+control).click({trial:true});}
   await mapBack(page);await detailBack(page);await routeBack(page,origin);
  }
  await page.evaluate(()=>{openSkyEventIss=__issOpenOriginal;navigationHistory.pushRoute('#/almanac');});await openEvents(page);

  // A late map-open result must not undo an unrelated route selected meanwhile.
  await page.evaluate(()=>{globalThis.__mapOpenOriginal=SkyMapUI.open;globalThis.__backOriginal=navigationHistory.goBack;globalThis.__lateBackCalls=0;const pending=new Promise(resolve=>{globalThis.__releaseMap=resolve;});SkyMapUI.open=()=>pending;navigationHistory.goBack=()=>{__lateBackCalls++;return __backOriginal();};});
  await openDetail(page,'moon-test');await page.locator('#skyEventOpenMap').click();await page.waitForFunction(()=>location.hash==='#/explore');
  await page.evaluate(async()=>{navigationHistory.pushRoute('#/iss');__releaseMap();await new Promise(resolve=>setTimeout(resolve,0));});assert.equal(await page.evaluate(()=>location.hash),'#/iss');assert.equal(await page.evaluate(()=>__lateBackCalls),0);
  await page.evaluate(()=>{SkyMapUI.open=__mapOpenOriginal;navigationHistory.goBack=__backOriginal;});await openEvents(page);

  await page.evaluate(()=>{AstroNotesAlmanacDashboard.skyEvents=async()=>({status:'ready',events:[],tonight:{items:[]},issues:[]});skyEventRetry();});await ready(page);assert.match(await page.locator('#skyEventsList').innerText(),/この期間に該当する/);
  await page.evaluate(()=>{AstroNotesAlmanacDashboard.skyEvents=async()=>{throw Error('Synthetic fetch failure');};skyEventRetry();});await page.waitForFunction(()=>skyEventState.status==='error');assert.match(await page.locator('#skyEventsList').innerText(),/取得できませんでした/);assert.equal(await page.locator('#skyEventsList').getByRole('button',{name:'再試行'}).count(),1);
  await page.evaluate(()=>{AstroNotesAlmanacDashboard.skyEvents=async()=>({...__skyFixture,status:'partial',issues:[{kind:'iss',message:'一部を取得できませんでした。',retryable:true}]});});await page.locator('#skyEventsList').getByRole('button',{name:'再試行'}).click();await page.waitForFunction(()=>skyEventState.status==='partial');
  await page.locator('.sky-events-coverage summary').click();await page.evaluate(()=>__restoreSkyFixture());await page.locator('.sky-events-coverage').getByRole('button',{name:'再試行'}).click();await ready(page);
  await page.evaluate(()=>{AstroNotesAlmanacDashboard.skyEvents=async()=>({status:'partial',events:[],tonight:{items:[]},issues:[{kind:'meteor',message:'収録期間外です。',retryable:false}]});skyEventRetry();});await page.waitForFunction(()=>skyEventState.status==='partial');assert.equal(await page.locator('#skyEventsPage').getByRole('button',{name:'再試行'}).count(),0);assert.match(await page.locator('#skyEventsList').innerText(),/取得できた情報/);

  await page.evaluate(()=>{globalThis.__skyPending=[];AstroNotesAlmanacDashboard.skyEvents=args=>new Promise(resolve=>__skyPending.push({args,resolve}));PLACE_PICKERS.skyEvents.set({name:'古い地点',latitude:35,longitude:139});});await page.waitForFunction(()=>__skyPending.length===1);
  await page.evaluate(()=>PLACE_PICKERS.skyEvents.set({name:'新しい地点',latitude:36,longitude:140}));await page.waitForFunction(()=>__skyPending.length===2);
  await page.evaluate(()=>__skyPending[1].resolve({...__skyFixture,events:[{...__skyFixture.events[0],id:'fresh',title:'新しい地点の月'}]}));await ready(page);
  await page.evaluate(()=>{const stale={...__skyFixture,events:[{...__skyFixture.events[0],id:'stale',title:'古い地点の月'}]};__skyPending[0].args.onUpdate(stale);__skyPending[0].resolve(stale);});assert.match(await page.locator('#skyEventsList').innerText(),/新しい地点の月/);assert.doesNotMatch(await page.locator('#skyEventsList').innerText(),/古い地点の月/);
  await page.evaluate(()=>{const T=AstroNotesHomeTime,day=T.start(Date.now());globalThis.__expiryCalls=[];AstroNotesAlmanacDashboard.skyEvents=async args=>{__expiryCalls.push({fromMs:args.fromMs,toMs:args.toMs});return {...__skyFixture,events:[{...__skyFixture.events[1],id:'expired',title:'終了したISS',at:Date.now()-120000,endAt:Date.now()-1000},{...__skyFixture.events[0],id:'future',title:'これからの月',at:Date.now()+3600000}],tonight:{items:[{id:'overnight',kind:'moon',title:'月',at:T.atHour(T.addDays(day,1),0)+39*60000,endAt:T.atHour(T.addDays(day,1),6)+4*60000,summary:'翌朝の月'}]}};};});
  await setDay(page,await page.evaluate(()=>AstroNotesHomeTime.date(Date.now())));await page.evaluate(()=>skyEventRetry());await ready(page);
  assert.doesNotMatch(await page.locator('#skyEventsList').innerText(),/終了したISS/);assert.match(await page.locator('#skyTonightItems').innerText(),/翌00:39〜06:04/);
  const callsBefore=await page.evaluate(()=>__expiryCalls.length);await page.evaluate(()=>{skyEventState.expiresAt=Date.now()-1;document.dispatchEvent(new Event('visibilitychange'));});await page.waitForFunction(n=>__expiryCalls.length>n,callsBefore);await ready(page);
  const timerCalls=await page.evaluate(()=>__expiryCalls.length);await page.evaluate(()=>{skyEventState.expiresAt=Date.now()+10;skyEventScheduleRefresh();});await page.waitForFunction(n=>__expiryCalls.length>n,timerCalls);await ready(page);
  await setDay(page,await page.evaluate(()=>AstroNotesHomeTime.date(AstroNotesHomeTime.addDays(Date.now(),-1))));assert.match(await page.locator('#skyEventsList').innerText(),/終了したISS/);
  await setDay(page,'2030-12-31');assert((await page.evaluate(()=>__expiryCalls.at(-1).toMs))<=Date.UTC(2031,0,1));assert.match(await page.locator('#skyEventsPage .sky-events-context').innerText(),/対応期間の上限/);

  // Leaving during a calculation cancels ownership; its late result cannot
  // repopulate Home or reopen a hidden events page.
  await page.evaluate(()=>{globalThis.__leaveJob=null;AstroNotesAlmanacDashboard.skyEvents=args=>new Promise(resolve=>{globalThis.__leaveJob={args,resolve};});skyEventRetry();});await page.waitForFunction(()=>__leaveJob!==null);
  await page.evaluate(()=>navigationHistory.pushRoute('#/almanac'));await page.evaluate(()=>{__leaveJob.args.onUpdate(__skyFixture);__leaveJob.resolve(__skyFixture);});
  assert.equal(await page.evaluate(()=>location.hash),'#/almanac');assert.equal(await page.locator('#skyEventsPage').isVisible(),false);assert.equal(await page.locator('#skyEventsHome,#skyEventsUpcoming').count(),0);assert.equal(await page.evaluate(()=>__leaveJob.args.isCurrent()),false);
  assert.deepEqual(errors,[]);record({engine,width,homeModelCalls:0,normalRoute:true,kinds:4,periods:[7,30,90],handoff:true,nonHomeOrigins:['explore','iss'],windowScroll:true,missing:true,retry:true,stale:true,expiry:true,upperBound:true,overnight:true});
 }finally{await context.close();}}
 if(widths.includes(390)){const{page,context,errors}=await setup(browser,390,false);try{
  await openEvents(page);await openDetail(page,'moon-test');await page.locator('#skyEventOpenMap').click();await page.locator('#skyMapAccess').waitFor();assert.match(await page.locator('#skyMapAccessMessage').innerText(),/ログイン|利用/);await mapBack(page);await detailBack(page);assert.deepEqual(errors,[]);record({engine,guest:true,events:true,accessGate:true,return:true});
 }finally{await context.close();}}
 }finally{await browser.close();}}
 fs.writeFileSync(out+'/results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
