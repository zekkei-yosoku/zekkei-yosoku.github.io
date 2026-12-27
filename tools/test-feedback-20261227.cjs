require('./no-open-meteo.cjs');  // テストのブラウザから Open-Meteo へ出さない
// 2026-12-27 フィードバックの修正を実画面で確かめる。APIと候補の計算は偽物。
//   FEEDBACK_BASE=http://127.0.0.1:8993/ [FEEDBACK_OUT=dir] [FEEDBACK_WIDTH=390] [FEEDBACK_THEME=dark] node tools/test-feedback-20261227.cjs [chrome|webkit]
const {openExploreFields}=require('./explore-open-conditions.cjs');
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const {fixture}=require('./candidate-date-fixture.cjs');
const base=process.env.FEEDBACK_BASE||'http://127.0.0.1:8993/',engine=process.argv[2]||'webkit',out=process.env.FEEDBACK_OUT||'',width=Number(process.env.FEEDBACK_WIDTH||390),theme=process.env.FEEDBACK_THEME||'dark';
const tools=['records','tower','diamond','pearl','skymap','multiscene','plane','iss'],headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
(async()=>{
 const browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'chrome',headless:true}));let failed=0;
 async function check(name,{user=false,route='#/',state={}},fn){
  const context=await browser.newContext({viewport:{width,height:844},colorScheme:theme,locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'});
  if(user)await context.addInitScript(fixture,tools);
  await context.route('**/*',async r=>{const u=new URL(r.request().url());
   if(u.origin===new URL(base).origin)return r.continue();
   const send=(json,status=200)=>r.fulfill({status,headers,json});
   if(/msearch\.gsi/.test(u.hostname)){state.lookups=(state.lookups||0)+1;return send([{geometry:{coordinates:[139.71,35.64]},properties:{title:'検査県検査市検査町一丁目'}}]);}
   if(!/zekkei-api|localhost:8787/.test(u.origin))return r.abort();
   if(u.pathname==='/tools/skymap/access'&&state.hang)return;
   if(u.pathname==='/login'){if(r.request().method()==='OPTIONS')return send({});state.fresh=true;return send({token:'fresh',loginId:'date-test',role:'admin',tools});}
   if(u.pathname==='/admin/ui')return state.fresh?send({version:1,module:"export const entry=({open})=>{const b=document.createElement('button');b.textContent='管理者の画面';b.onclick=open;return b;};export const mount=()=>()=>{};"}):send({error:'確認のため、もう一度ログインしてください',code:'reauth_required'},401);
   return send({allowed:user,tool:'skymap',loginId:'date-test',role:state.owner?'admin':'user',ownerAdmin:!!state.owner,tools:user?tools:[],favorites:[],sightings:[],records:[],rev:1,more:false});});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
  const shot=n=>out?page.screenshot({path:path.join(out,`${engine}-${width}-${theme}-${n}.png`)}):null;
  try{await page.goto(base+route);await page.waitForFunction(()=>typeof SkyMapUI==='object'&&!!SkyMapUI&&typeof AstroNotesCandidatePicker==='object');await page.evaluate(()=>startupSessionReady);
   await fn(page,state,shot);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'横にはみ出す');assert.deepEqual(errors,[]);console.log('PASS',name);}
  catch(e){failed++;console.log('FAIL',name,e.message.slice(0,500));await shot('fail-'+name.slice(0,8));}
  await context.close();
 }
 const jobs=[
 ['未ログインでも探すの入口が見え、案内が出る',{},async(p,s,shot)=>{
  await p.locator('#toolsButton').click();await p.locator('#mapMenu').waitFor({state:'visible'});await p.waitForTimeout(300);await shot('guest-menu');
  assert.match(await p.locator('#mapMenu').innerText(),/^探す/);for(const id of ['#framingMenu','#recordsMenu','[data-id=plane]','[data-id=iss]'])assert.ok(await p.locator('#toolsMenu '+id).isHidden(),id);
  await p.locator('#mapMenu').click();await p.locator('#skyMapAccessLogin').waitFor({state:'visible'});await p.waitForTimeout(300);await shot('guest-explore');
  assert.match(await p.locator('#skyMapAccessMessage').innerText(),/^探すを使うにはログインしてください。.*撮影地点と日時を探せます。$/);assert.ok(await p.locator('#skyMapContent').isHidden());assert.ok(await p.locator('#toolsMenu').isHidden(),'メニューが残る');}],
 ['権限確認が返らなければ再試行を出す',{user:true,route:'#/explore',state:{hang:true}},async(p,s,shot)=>{
  assert.match(await p.locator('#skyMapAccessMessage').innerText(),/確認しています/);await p.locator('#skyMapAccessRetry').waitFor({state:'visible',timeout:15000});await shot('access-timeout');
  assert.match(await p.locator('#skyMapAccessMessage').innerText(),/再試行してください/);s.hang=false;await p.locator('#skyMapAccessRetry').click();await p.waitForFunction(()=>document.getElementById('skyMapAccess').hidden&&!document.getElementById('skyMapContent').hidden);}],
 ['設定から入り直すと管理者の入口が戻る',{user:true,state:{owner:true}},async(p,s,shot)=>{
  await p.locator('#authButton').click();await p.getByRole('button',{name:'ログインして管理者の画面を確認'}).click();
  await p.locator('#authId').fill('date-test');await p.locator('#authPw').fill('synthetic');await p.locator('#pwLogin').click();
  await p.locator('#settingsPrivateEntry').getByRole('button',{name:'管理者の画面',exact:true}).waitFor({state:'visible'});await shot('admin-entry');
  assert.ok(await p.locator('#authSheet').isHidden());}],
 ['パスキーが終わらなければ理由を出す',{},async(p,s,shot)=>{
  await p.evaluate(()=>{window.PublicKeyCredential??=function(){};Object.defineProperty(navigator,'credentials',{configurable:true,value:{get:async()=>{throw new DOMException('x','NotAllowedError');}}});});
  await p.route('**/passkey/login/begin',r=>r.fulfill({status:200,headers,json:{challengeId:'c',options:{challenge:'AAAA'}}}));
  await p.locator('#authButton').click();await p.locator('#passkeyLogin').click();await p.locator('#authErr').waitFor({state:'visible'});await shot('passkey');assert.match(await p.locator('#authErr').innerText(),/パスキーでのログインは完了していません/);}],
 ['地点の検索語と候補が揃い、案内の操作が実在する',{},async(p,s,shot)=>{
  await p.locator('#placeButton').click();assert.match(await p.locator('#favList').innerText(),/地点名の横の ☆ を押すと追加できます/);
  await p.locator('#searchBox').fill('スカイツリー');await p.locator('#searchResults [data-sr]').first().waitFor();await p.evaluate(()=>document.getElementById('placeSheet').close());await p.locator('#placeButton').click();
  await p.locator('#searchResults [data-sr]').first().waitFor();assert.equal(await p.locator('#searchBox').inputValue(),'スカイツリー');await shot('place-search');
  await p.locator('#searchResults [data-sr]').first().click();await p.locator('#placeButton').click();assert.equal(await p.locator('#searchBox').inputValue(),'','選び終えた語が残る');
  // 端末内に無い住所も、調べ終えた結果は開き直しで残り、通信は増えない
  await p.locator('#searchBox').fill('検査市検査町一丁目');await p.locator('#searchBoxGo').click();const found=p.locator('#searchResults [data-sr]',{hasText:'検査町一丁目'}).first();await found.waitFor();const n=s.lookups;
  await p.evaluate(()=>document.getElementById('placeSheet').close());await p.waitForFunction(()=>!document.querySelector('#searchResults [data-sr]'));await p.locator('#placeButton').click();await found.waitFor();await p.waitForTimeout(500);assert.ok(await found.isVisible());assert.equal(s.lookups,n);}],
 ['距離の指定、距離と方角、候補なしの理由',{user:true,route:'#/explore'},async(p,s,shot)=>{
  await p.evaluate(async()=>{await AstroNotesAssets.ensureModels();groundAt=async()=>25;aimBuildingDays=async()=>[];SkyMapUI.setTarget('skytree');const b=document.getElementById('skyMapBody');b.value='moon';b.onchange();SkyMapUI.setTime(Date.parse('2026-11-16T03:58:31+09:00'));});
  const action=p.locator('#candidateSearchAction'),range=p.locator('.candidate-query-range'),status=p.locator('#candidateSearchFeedback [role=status]'),rows=p.locator('#candidateUnifiedResults .list-item:visible');
  const idle=()=>p.waitForFunction(()=>{const b=document.getElementById('candidateSearchAction');return b?.dataset.state==='idle'&&b.hasAttribute('data-candidate-started');});
  await action.waitFor({state:'visible'});assert.match(await range.innerText(),/対象から6km以上/);
  await action.click();await idle();await p.waitForFunction(()=>AstroNotesCandidatePicker.visibleRows().length===2);await shot('distance-none');
  assert.ok(await p.evaluate(()=>{const s=document.getElementById('exploreConditions').getBoundingClientRect(),m=document.getElementById('skyMapCanvas').getBoundingClientRect();return Math.abs(s.width-m.width)<=2;}),'シートが地図の幅に届かない');
  assert.match(await rows.first().innerText(),/対象まで7\.\dkm（(?:東|東北東)）/);
  await p.locator('#additionalCandidateSearch details > summary').first().click();const choice=p.locator('#candidateMinDistance');await choice.selectOption('5000');
  await p.waitForFunction(()=>/5km以上/.test(document.querySelector('.candidate-query-range').textContent));await shot('distance-choice');
  await action.click();await idle();await p.waitForFunction(()=>AstroNotesCandidatePicker.visibleRows().length===2);
  assert.equal(await p.evaluate(()=>dateFixture.lastPlan.minDistanceM),5000);
  // 記録の地点の候補にも同じ下限が掛かる
  assert.deepEqual(await p.evaluate(()=>{const box=document.createElement('div'),at=SkyMapUI.selectionState().at,t=SkyMapUI.selectionState().target;
   const rows=[1,9].map(km=>({id:'r'+km,event:{at},place:{name:km+'km',latitude:t.latitude-km/111.195,longitude:t.longitude},assumedObserver:{latitude:t.latitude-km/111.195,longitude:t.longitude,elevation:25,eyeM:1.5}}));
   for(const row of rows){const b=document.createElement('button');b.className='list-item';b.textContent=row.place.name;box.append(b);}
   const keep=AstroNotesCandidatePicker.registerRegistered;let kept;AstroNotesCandidatePicker.registerRegistered=(_,list)=>{kept=list.map(x=>x.id);};
   try{AstroNotesCandidatePicker.registerRegisteredFromSession(box,rows,null,()=>true);}finally{AstroNotesCandidatePicker.registerRegistered=keep;}return kept;}),['r9']);
  // ページを読み直しても、距離の指定ごと結果が戻る（探し直さない）
  await p.reload();await p.waitForFunction(()=>typeof AstroNotesCandidatePicker==='object'&&!!document.querySelector('.candidate-query-range'));
  await p.waitForFunction(()=>/5km以上/.test(document.querySelector('.candidate-query-range').textContent)&&AstroNotesCandidatePicker.visibleRows().length===2);
  assert.equal(await p.evaluate(()=>dateFixture.loads.length),0,'読み直しで探し直した');await shot('distance-restored');
  await p.evaluate(async()=>{await AstroNotesAssets.ensureModels();groundAt=async()=>25;aimBuildingDays=async()=>[];});
  if(!await choice.isVisible())await p.locator('#additionalCandidateSearch details > summary').first().click();await choice.selectOption('8000');await p.waitForFunction(()=>/8km以上/.test(document.querySelector('.candidate-query-range').textContent));
  await action.click();await idle();await p.waitForTimeout(300);await shot('distance-empty');
  const text=await status.innerText();assert.match(text,/候補がありません/);assert.match(text,/対象から7\.\dkmの2地点を確認（指定した距離の外2）/);assert.match(text,/「対象からの距離」を変えて/);
  // 検索中に条件を変えたら、止めたことを言う
  await p.evaluate(()=>{dateFixture.holdNext=true;});await action.click();await p.waitForFunction(()=>dateFixture.holds.length===1);await shot('searching');
  await p.evaluate(()=>SkyMapUI.setTarget('tokyotower'));await p.waitForFunction(()=>/条件が変わったため、前の検索を止めました/.test(document.querySelector('#candidateSearchFeedback [role=status]').textContent));await shot('stopped');
  await p.evaluate(()=>dateFixture.holds[0].release());}],
 ];
 for(let i=0;i<jobs.length;i+=3)await Promise.all(jobs.slice(i,i+3).map(job=>check(...job)));
 await browser.close();console.log(failed?`FAIL ${failed}`:'PASS all');process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
