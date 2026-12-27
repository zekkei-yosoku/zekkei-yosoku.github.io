require('./no-open-meteo.cjs');  // テストのブラウザから Open-Meteo へ出さない
// 2026-12-27 残っていた5項目（いずれか・写真評価の戻り先・記録の空の状態・写真の削除・人工衛星の進み具合）を実画面で確かめる。APIは偽物。
//   REMAIN_BASE=http://127.0.0.1:8993/ [REMAIN_OUT=dir] [REMAIN_WIDTH=390] [REMAIN_THEME=dark] node tools/test-feedback-remaining-20261227.cjs [chrome|webkit]
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {fixture}=require('./candidate-date-fixture.cjs'),{openExploreFields}=require('./explore-open-conditions.cjs');
const base=process.env.REMAIN_BASE||'http://127.0.0.1:8993/',engine=process.argv[2]||'webkit',out=process.env.REMAIN_OUT||'';
const width=Number(process.env.REMAIN_WIDTH||390),theme=process.env.REMAIN_THEME||'dark';
const tools=['records','tower','diamond','pearl','skymap','multiscene','plane','iss'],headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const tle=fs.readFileSync(path.join(__dirname,'../fixtures/iss-20260929.tle'),'utf8'),taken=Date.parse('2026-06-05T18:50:00+09:00');
(async()=>{
 const browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'chrome',headless:true}));let failed=0;
 async function check(name,{route='#/',at='',guest=false,tile=null},fn){
  const context=await browser.newContext({viewport:{width,height:844},colorScheme:theme,locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'}),state={deleted:[]};
  if(!guest)await context.addInitScript(fixture,tools);
  await context.route('**/*',async r=>{const u=new URL(r.request().url());
   if(u.origin===new URL(base).origin)return r.continue();
   if(u.hostname==='celestrak.org')return r.fulfill({status:200,headers,contentType:'text/plain',body:tle});
   if(!/zekkei-api|localhost:8787/.test(u.origin))return r.abort();
   if(u.pathname.startsWith('/ratings/sky')&&r.request().method()!=='OPTIONS'){if(r.request().method()==='POST')state.items=Array.from({length:10},(_,i)=>'sky-'+String(i+1).padStart(2,'0'));return r.fulfill({status:200,headers,json:{setVersion:'sky-rating-v1',scale:'sky-colour-strength/1',assignment:state.items?{id:'a1',items:state.items}:null,submission:null}});}
   if(u.pathname==='/login')return r.fulfill({status:200,headers,json:{token:'t',loginId:'date-test',role:'user',tools}});
   if(u.pathname==='/photos/delete'){if(r.request().method()==='POST')state.deleted.push(r.request().postDataJSON().id);return r.fulfill({status:200,headers,json:{ok:true}});}
   if(u.pathname==='/photos')return r.fulfill({status:200,headers,json:{photos:state.deleted.length?[]:[{id:'p1',phenomenon:'sunset',score:55,taken_at:taken,tile}]}});
   return r.fulfill({status:200,headers,json:{allowed:!guest,tool:'skymap',loginId:'date-test',role:'user',tools:guest?[]:tools,favorites:[],sightings:[],records:[],rev:1,more:false}});});
  const page=await context.newPage(),errors=require('./page-errors.cjs').collectPageErrors(page);page.setDefaultTimeout(20000);if(at)await page.clock.setFixedTime(new Date(at));
  const shot=n=>out?page.screenshot({path:path.join(out,`${engine}-${width}-${theme}-${n}.png`)}):null;
  try{await page.goto(base+route);await page.waitForFunction(()=>typeof MyPlacesUI==='object'&&typeof startupSessionReady!=='undefined');await page.evaluate(()=>startupSessionReady);
   await fn(page,state,shot);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'横にはみ出す');assert.deepEqual(errors,[]);console.log('PASS',name);}
  catch(e){failed++;console.log('FAIL',name,e.message.slice(0,500));await shot('fail-'+name.slice(0,6));}
  await context.close();
 }
 await Promise.all([
 check('写真評価から予測へ戻る（ログインを挟んでも）',{},async(p,s,shot)=>{
  const invite=p.locator('#skyRatingInvite');await invite.scrollIntoViewIfNeeded();await shot('rating-invite');assert.match(await invite.innerText(),/実際の空と合っているか[\s\S]*評価にはログインが必要/);
  await invite.locator('a').click();await p.waitForURL('**/sky-rating.html');await p.locator('#start:not([disabled])').waitFor();await shot('rating');assert.match(await p.locator('#back').innerText(),/予測へ/);
  await p.locator('#back').click();await p.locator('#skyRatingInvite').waitFor();
  // 評価の途中でログインへ寄ると、ログイン済みなら自動で評価へ戻る。その時の1つ前の履歴は予測ではない
  await invite.locator('a').click();await p.waitForURL('**/sky-rating.html');await p.locator('#start:not([disabled])').waitFor();await p.evaluate(()=>{window.__first=true;document.getElementById('loginAgain').click();});
  await p.waitForFunction(()=>location.pathname.endsWith('/sky-rating.html')&&!window.__first);await p.locator('#start:not([disabled])').waitFor();await p.locator('#back').click();
  await p.waitForURL(u=>u.hash==='#/');await p.locator('#skyRatingInvite').waitFor();}),
 check('未ログインの評価はログインへ寄り、やめても予測へ戻れる',{guest:true,route:''},async p=>{
  await p.evaluate(()=>applyRoute());await p.goto(base+'#/');await p.locator('#skyRatingInvite a').click();await p.waitForURL('**/sky-rating.html');
  for(const id of ['#back','#finishBack'])assert.equal(await p.locator(id).evaluate(a=>a.href),base+'#/');
  await p.locator('#start:not([disabled])').click();await p.locator('#passkeyLogin').waitFor({state:'visible'});await p.locator('#authClose').click();await p.locator('#authSheet').waitFor({state:'hidden'});await p.waitForTimeout(300);assert.ok(!/sky-rating/.test(p.url()));
  await p.goto(base+'sky-rating.html');await p.locator('#start:not([disabled])').click();await p.locator('#authId').fill('date-test');await p.locator('#authPw').fill('synthetic');await p.locator('#pwLogin').click();
  await p.waitForURL('**/sky-rating.html');await p.locator('#accountLine',{hasText:'date-test'}).waitFor();await p.locator('#start:not([disabled])').click();
  for(let i=1;i<=10;i++){await p.waitForFunction(n=>new RegExp('^'+n+' / 10').test(document.getElementById('progressText').textContent),i);await p.locator('#choices:not([disabled]) [data-value="2"]').click();}await p.locator('#finish').waitFor();
  await p.locator('#finishBack').click();await p.waitForURL(u=>u.href===base+'#/');await p.waitForFunction(()=>!document.getElementById('listView').hidden);await p.goto(base+'sky-rating.html');
  await p.locator('#back').click();await p.waitForURL(u=>u.href===base+'#/');await p.waitForFunction(()=>!document.getElementById('listView').hidden);}),
 check('履歴の☆と×は離れ、×は取り消せる。以前の予定も「いずれか」で出る',{route:'#/skymap'},async(p,s,shot)=>{
  await p.evaluate(()=>{recentHistory.history.add('places',{name:'検査の場所',subtitle:'',latitude:35.6,longitude:139.7});document.getElementById('skyMapRecentOpen').click();});
  const row=p.locator('.history-row',{hasText:'検査の場所'}).first();
  if(!await row.isVisible().catch(()=>false)){await p.locator('[data-history-panel=recent]').click();await p.locator('[data-recent-kind=places]').click();}
  await row.waitFor();const [star,del]=await row.locator('.history-remove').all(),a=await star.boundingBox(),b=await del.boundingBox();await shot('history');
  assert.ok(b.x-(a.x+a.width)>=11&&b.width>=44&&b.x+b.width<=width,'間隔 '+JSON.stringify([a,b]));await del.click();await row.waitFor({state:'detached'});await p.locator('[data-recent-undo]').click();await row.waitFor();
  const titles=await p.evaluate(()=>{const t=aimTargetList().find(x=>x.id==='skytree'),v={t:{id:t.id,name:t.name},body:'moon',o:['x',35.6,139.7,0,1.5],at:Date.now(),ov:{v:1}},keep=scheduleStore;
   const list=['月 × 全て（A、B）','本人が全て（付けた名前'].map((title,i)=>({id:'t'+i,value:v,title,start:Date.now()+i+1e6,end:Date.now()+2e6,savedAt:1}));scheduleStore={list:()=>list};
   location.hash='#/records';document.getElementById('recordsView').hidden=false;setNotebookTab('plans');const out=[...document.querySelectorAll('#scheduleHub strong')].map(e=>e.textContent);scheduleStore=keep;return out;});
  assert.deepEqual(titles,['月 × いずれか（A、B）','本人が全て（付けた名前']);}),
 check('対象2件は「いずれか」と出て、共有の題と復元も揃う',{route:'#/explore'},async(p,s,shot)=>{
  await p.evaluate(async()=>{await AstroNotesAssets.ensureModels();groundAt=async()=>25;aimBuildingDays=async()=>[];SkyMapUI.setTarget('skytree');aimSetSceneExtras(['tokyotower']);SkyMapUI.render();});
  await openExploreFields(p);const field=p.locator('#skyMapOverlapTarget');await field.waitFor({state:'visible'});
  assert.deepEqual(await field.locator('option').allTextContents(),['東京スカイツリー','東京タワー','いずれか']);await field.selectOption('__all');
  assert.equal(await field.getAttribute('aria-label'),'重ねる対象：いずれか（東京スカイツリー、東京タワー）');await shot('overlap-either');
  const r=await p.evaluate(()=>{const O=AstroNotesTrialOverlap,t=SkyMapUI.selectionState().target,card={title:'月 × '+t.name,rows:[['重ね方','']]},payload={kind:'aim',t:{id:t.id}};O.annotate('plan',card,payload);
   const all=O.isAll();O.restore({kind:'aim',t:{id:t.id,name:t.name}});const one=O.isAll();O.restore(payload);const back=O.isAll();
   payload.ov.members[1].id='fav:missing';payload.t.name=t.name;O.restore(payload);O.sync?.();return {all,one,back,missing:O.isAll(),title:card.title,row:card.rows[0][1],label:O.label()};});
  assert.deepEqual([r.all,r.one,r.back,r.missing],[true,false,true,false]);assert.equal(r.title,'月 × いずれか（東京スカイツリー、東京タワー）');assert.equal(r.row,'いずれか（東京スカイツリー、東京タワー）に重なる');}),
 check('共有URLの「いずれか」は別の端末でも復元し、対象が欠ければ知らせる',{},async(p,s,shot)=>{
  // 画面の共有ボタンが作るリンクを、そのまま受け取る側で開く
  await p.evaluate(async()=>{await AstroNotesAssets.ensureModels();groundAt=async()=>25;aimBuildingDays=async()=>[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied=t;}}});
   location.hash='#/explore';});await p.waitForFunction(()=>!!SkyMapUI.selectionState());
  await p.evaluate(()=>{SkyMapUI.setObserver({id:'share-from',name:'共有元',latitude:35.583465,longitude:139.568839,elevation:83,eyeHeightAGL:1.5});SkyMapUI.setTarget('skytree');aimSetSceneExtras(['tokyotower']);SkyMapUI.render();});
  await openExploreFields(p);await p.locator('#skyMapOverlapTarget').selectOption('__all');
  const full=await p.evaluate(async()=>(await preparePlanShare({dataset:{planSource:'skymap'}})).url);
  const urls=[full,await p.evaluate(url=>{const v=AstroNotesPlan.decode(new URL(url).hash.slice(3));v.ov.members=v.ov.members.map(m=>m.id==='tokyotower'?{...m,id:'fav:missing'}:m);return AstroNotesPlan.link(v);},full)];
  const own={'sorami.sceneExtras:date-test':'["shibuya-sky"]','sorami.sceneOverlap:date-test':'{"all":true}'};
  for(const [i,url] of urls.entries()){await p.evaluate(o=>{for(const k in o)localStorage.setItem(k,o[k]);},own);const page=await p.context().newPage();page.setDefaultTimeout(20000);await page.goto(base+new URL(url).hash);
   await page.waitForFunction(()=>typeof aim!=='undefined'&&!!aim.target&&aim.target?.id===aim.sharedTarget?.id);await page.evaluate(()=>startupSessionReady);
   await page.waitForFunction(want=>!!aim.sharedOverlap&&AstroNotesTrialOverlap.isAll()===want,i===0);await page.waitForFunction(()=>document.getElementById('skyMapOverlapNotice'));
   const r=await page.evaluate(()=>({all:AstroNotesTrialOverlap.isAll(),members:AstroNotesTrialOverlap.members().map(t=>t.id),notice:document.getElementById('skyMapOverlapNotice').textContent}));
   assert.deepEqual(await page.evaluate(o=>Object.fromEntries(Object.keys(o).map(k=>[k,localStorage.getItem(k)])),own),own,'受け取った側の保存済みの選択が変わる');
   if(i===0)assert.deepEqual([r.all,r.members.join(),r.notice],[true,'skytree,tokyotower','']);else{assert.equal(r.all,false);assert.deepEqual(r.members,['skytree']);await page.locator('#exploreBackToCandidates').click();await openExploreFields(page);await page.locator('#skyMapOverlapNotice').waitFor({state:'visible'});assert.ok(await page.locator('#skyMapOverlapTarget').isHidden());
    // 選び直した時と、別の共有を開いた時は、前の案内を残さない
    const again=()=>page.evaluate(u=>{restoreSharedPlan(AstroNotesPlan.decode(new URL(u).hash.slice(3)));AstroNotesTrialOverlap.sync();return document.getElementById('skyMapOverlapNotice').textContent;},url),gone=async()=>{assert.equal(await page.locator('#skyMapOverlapNotice').textContent(),'');assert.ok(await page.locator('#skyMapOverlapNotice').isHidden());};
    assert.notEqual(await again(),'');await page.evaluate(()=>{AstroNotesTrialOverlap.chooseMain(['fuji'],'skytree');AstroNotesTrialOverlap.sync();});await gone();
    assert.notEqual(await again(),'');await page.evaluate(u=>{const v=AstroNotesPlan.decode(new URL(u).hash.slice(3));delete v.ov;restoreSharedPlan(v);AstroNotesTrialOverlap.sync();},url);await gone();assert.match(r.notice,/共有された「いずれか」の対象の一部をこの端末で表示できないため、東京スカイツリーに重ねます/);}
   if(i===0){// 共有を離れて「探す」を再読み込みしても、自分の対象と混ざらない
    await page.evaluate(()=>{location.hash='#/explore';});await page.waitForTimeout(500);await page.goto(base+'?reload=1#/explore');await page.waitForFunction(()=>typeof SkyMapUI!=='undefined'&&SkyMapUI.selectionState?.()?.target?.id==='skytree');
    assert.deepEqual(await page.evaluate(()=>[AstroNotesTrialOverlap.isAll(),AstroNotesTrialOverlap.members().map(t=>t.id).join()]),[true,'skytree,tokyotower']);
    assert.deepEqual(await page.evaluate(o=>Object.fromEntries(Object.keys(o).map(k=>[k,localStorage.getItem(k)])),own),own);
    const saved=()=>page.evaluate(()=>[store.get('sorami.sceneExtras:date-test',null),store.get('sorami.sceneOverlap:date-test',null)]);
    // 主対象を選び直すと、画面の対象と重ね方が一緒に保存される
    await page.evaluate(()=>{const e=document.getElementById('skyMapOverlapTarget');e.value='skytree';e.onchange();});assert.deepEqual(await saved(),[['tokyotower'],{all:false}]);
    // 履歴・予定から開く時は従来どおり保存する
    await page.evaluate(u=>restoreSharedPlan(AstroNotesPlan.decode(new URL(u).hash.slice(3)),{persist:false}),url);assert.deepEqual(await saved(),[['tokyotower'],{all:true}]);assert.equal(await page.evaluate(()=>aim.sharedOverlap),null);
    // 別の人のログインで、共有の一時値も主対象と一緒に捨てる
    await page.evaluate(async()=>{aim.sharedOverlap={all:true,ids:['tokyotower']};dataOwner='date-test';clearAuth();await onLoggedIn({token:'t2',loginId:'other-test',role:'user',tools:['records','tower','skymap','multiscene']},false);});
    assert.deepEqual(await page.evaluate(()=>[aim.sharedTarget,aim.sharedOverlap]),[null,null]);}await page.close();}}),
 check('記録の空の状態に次の操作が出て、1件あれば消える',{route:'#/records'},async(p,s,shot)=>{
  await p.evaluate(()=>{favorites=[];setNotebookTab('points');MyPlacesUI.renderRecordsHub();});const hub=p.locator('#myRecordsHub');
  await hub.getByText('撮影地点はまだありません',{exact:true}).waitFor();await shot('records-empty');
  assert.ok(await hub.getByLabel('対象で絞り込む').isHidden());assert.ok(await hub.locator('.my-add-point').isVisible());
  const box=await hub.getByRole('button',{name:'撮影機会を探す'}).boundingBox();assert.ok(box.height>=44);
  assert.ok(await p.locator('#notebookEdit').isDisabled());await p.locator('#notebookTargetsTab').click();await p.locator('#recordTargets').getByText(/最初から選べる対象は、登録しなくても使えます/).waitFor();await shot('targets-empty');
  await p.evaluate(()=>{favorites=[{id:'one',name:'検査の地点',latitude:35.68,longitude:139.71,elevation:9,eyeHeightAGL:1.5,recordRegistered:true}];setNotebookTab('points');MyPlacesUI.renderRecordsHub();});
  await hub.getByText('検査の地点').waitFor();assert.equal(await hub.locator('.answer-empty').count(),0);assert.ok(await hub.getByLabel('対象で絞り込む').isVisible());
  await p.locator('#notebookEdit').click();assert.ok(await p.locator('.my-add-point').isHidden());
  await p.evaluate(()=>{favorites=[];setNotebookTab('points');MyPlacesUI.renderRecordsHub();});assert.ok(await hub.locator('.my-add-point').isVisible(),'0件で編集のまま');await hub.getByRole('button',{name:'撮影機会を探す'}).click();await p.waitForFunction(()=>location.hash==='#/explore');}),
 check('写真の削除は画像の外にあり、対象を示して確かめる',{route:'#/forecast/results',tile:'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%224%22 height=%223%22%3E%3Crect width=%224%22 height=%223%22 fill=%22orange%22/%3E%3C/svg%3E'},async(p,s,shot)=>{
  const card=p.locator('.ph-card'),del=card.getByRole('button',{name:'06/05 夕焼けの写真を削除'}),asked=[];let accept=false;
  p.on('dialog',d=>{asked.push(d.message());return accept?d.accept():d.dismiss();});
  await del.scrollIntoViewIfNeeded();await shot('photo-delete');const b=await del.boundingBox(),i=await card.locator('.ph-blank,img').first().boundingBox();
  assert.ok(b.height>=44&&b.y>=i.y+i.height,'画像に重なる');await card.locator('.ph-blank,img').first().click();assert.equal(asked.length,0);
  await del.click();assert.match(asked[0],/06\/05 夕焼けの写真/);assert.deepEqual(s.deleted,[]);
  accept=true;await del.click();await p.waitForFunction(()=>!document.querySelector('.ph-card'));assert.deepEqual(s.deleted,['p1']);}),
 check('人工衛星の計算に進み具合が出る',{route:'#/almanac',at:'2026-09-30T00:00:00+09:00'},async(p,s,shot)=>{
  await p.evaluate(()=>{window.__seen=[];const el=document.getElementById('issProgress');new MutationObserver(()=>__seen.push([el.children[0].textContent,el.children[1].textContent])).observe(el,{childList:true,subtree:true,characterData:true});location.hash='#/iss';});
  const box=p.locator('#issProgress'),stage=p.locator('#issProgressLive');await p.waitForFunction(()=>/%/.test(document.getElementById('issProgress').textContent));await shot('iss-progress');
  await p.waitForFunction(()=>/観測候補/.test(document.getElementById('issProgress').textContent),null,{timeout:60000});await shot('iss-stands');
  // 選んだ回の説明が長くても、320pxでも、回数まで見える
  const fit=await box.evaluate(e=>{document.getElementById('issStatus').textContent='長い地点名'.repeat(30);const n=e.children[1].getBoundingClientRect(),r=e.getBoundingClientRect();return n.width>0&&n.bottom<=r.bottom+1&&n.right<=innerWidth&&document.elementFromPoint(n.x+n.width/2,n.y+n.height/2)?.closest('#issProgress')===e;});assert.ok(fit,'回数が隠れる');
  assert.equal(await box.locator('[aria-hidden]').count(),0);assert.equal(await stage.textContent(),'観測候補を確認しています…');assert.match(await p.locator('#issListProgress').textContent(),/確認しています… \d+\/\d+回/);
  await p.waitForFunction(()=>issUi.state==='ready'&&iss.standsDone,null,{timeout:60000});await shot('iss-done');
  const seen=await p.evaluate(()=>__seen),parts=seen.map(([,n])=>/(\d+)%/.exec(n)).filter(Boolean).map(m=>+m[1]),hidden=async()=>{for(const id of ['#issProgress','#issListProgress'])assert.ok(!await p.locator(id).evaluate(e=>!e.hidden),id);};
  assert.ok(new Set(parts).size>=5,'割合が変わらない '+parts);assert.ok(parts.every((v,k)=>!k||v>=parts[k-1]),'割合が戻る');await hidden();
  // 失敗は「該当なし」と区別し、やり直せる。該当なしと条件変更でも進み具合は残らない
  const real=await p.evaluate(()=>{window.__real=AstroNotesISS.transitsAsync;AstroNotesISS.transitsAsync=async()=>{throw Error('x');};return issApply();});assert.equal(real,undefined);
  assert.match(await p.locator('#issStatus').innerText(),/計算できませんでした/);assert.ok(!/ありません/.test(await p.locator('#issList').textContent()));
  await p.evaluate(()=>{AstroNotesISS.transitsAsync=async()=>[];document.querySelector('[data-iss-retry]').click();});await p.waitForFunction(()=>/前を通る回はありません/.test(document.getElementById('issList').textContent));
  await hidden();
  await p.evaluate(()=>{AstroNotesISS.transitsAsync=__real;void issApply();document.getElementById('issMoon').click();});await p.waitForFunction(()=>issUi.state==='orbit');await p.waitForTimeout(500);
  await hidden();}),
 ]);
 await browser.close();process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
