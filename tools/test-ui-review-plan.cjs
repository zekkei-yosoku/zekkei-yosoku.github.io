require('./no-open-meteo.cjs');  // テストのブラウザから Open-Meteo へ出さない
// 2026-12-23 UIレビューの修正を実画面で確かめる。APIは偽の応答。
//   REVIEW_BASE=http://127.0.0.1:8992/ REVIEW_FORECAST=forecast.json [REVIEW_OUT=dir] [REVIEW_WIDTH=390] [REVIEW_THEME=dark] node tools/test-ui-review-plan.cjs [chrome|webkit]
const {chromium,webkit}=require('playwright'),assert=require('assert/strict'),fs=require('fs'),path=require('path');
const base=process.env.REVIEW_BASE||'http://127.0.0.1:8992/',engine=process.argv[2]||'webkit',out=process.env.REVIEW_OUT||'',width=Number(process.env.REVIEW_WIDTH||390),height=Number(process.env.REVIEW_HEIGHT||(width===667?375:width>800?936:844)),theme=process.env.REVIEW_THEME||'dark';
const forecast=JSON.parse(fs.readFileSync(process.env.REVIEW_FORECAST,'utf8')),FULL=['diamond','pearl','tower','skymap','framing','plane','iss','records','multiscene'];
const tle=fs.readFileSync(path.join(__dirname,'..','fixtures','iss-20260929.tle'),'utf8');
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const ready=()=>{try{return typeof PAGE_DIALOGS==='object';}catch{return false;}};
(async()=>{
 const b=await (engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{headless:true}:{channel:'chrome',headless:true});let failed=0;
 const shot=(p,n)=>out?p.screenshot({path:path.join(out,`${engine}-${width}-${theme}-${n}.png`)}):null;
 async function check(name,{user=false,route='#/',clock='2026-11-03T12:00:00+09:00'},fn){
  const c=await b.newContext({viewport:{width,height},colorScheme:theme,locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block'}),state={hold:false};
  await c.clock.setFixedTime(new Date(clock));
  if(user)await c.addInitScript(tools=>sessionStorage.setItem('sorami.token',JSON.stringify({token:'synthetic-spec',loginId:'spec',role:'user',tools})),FULL);
  await c.route('**/*',async r=>{const url=new URL(r.request().url());
   if(url.origin===new URL(base).origin)return r.continue();
   if(/zekkei-api|localhost:8787/.test(url.href)){
    if(url.pathname==='/prediction'){if(state.hold)return;return r.fulfill({status:200,headers,json:{...forecast,asOf:Date.now(),bundle:{...forecast.bundle,fetchedAt:Date.now()}}});}
    if(url.pathname.startsWith('/prediction'))return r.fulfill({status:503,headers,json:{error:'x'}});
    return r.fulfill({status:200,headers,json:{allowed:user,tool:'skymap',loginId:'spec',role:'user',tools:user?FULL:[],credentials:[],hasPassword:true,recoveryCodes:10,favorites:[],sightings:[],records:[],rev:1,more:false}});}
   if(url.hostname==='celestrak.org')return r.fulfill({status:200,headers,contentType:'text/plain',body:tle});
   return r.abort();});
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
  try{await p.goto(base+'index.html'+route);await p.waitForFunction(ready);await p.waitForTimeout(1200);await fn(p,state);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'横にはみ出す');assert.deepEqual(errors,[]);console.log('PASS',name);}
  catch(e){failed++;console.log('FAIL',name,e.message.split('\n').slice(0,3).join(' ').slice(0,400));await shot(p,'fail-'+name.slice(0,6));}
  await c.close();
 }
 const jobs=[
 ['UX11 凡例は表の上',{},async p=>{await shot(p,'list');const [l,m]=await p.evaluate(()=>['.mxlegend','.mxscroll'].map(s=>document.querySelector('#cards '+s).getBoundingClientRect().top));assert.ok(l<m,`${l} ${m}`);}],
 ['UX15 見出しは実日数',{route:'#/sunset'},async p=>{await shot(p,'detail');const n=await p.locator('#detailWeek .day').count();assert.match(await p.locator('#detailWeek h2').innerText(),new RegExp(`・${n}日間$`));}],
 ['UX17 未ログイン案内',{route:'#/forecast/results'},async p=>{await shot(p,'results');assert.match(await p.locator('body').innerText(),/結果を使うにはログインしてください/);}],
 ['UX19 読込中は新しい地点名',{},async (p,state)=>{state.hold=true;const next={name:'検査の移動先',latitude:43.06,longitude:141.35,elevation:20,subtitle:'札幌'};
  await p.evaluate(x=>{selectPlace(x);},next);await p.waitForTimeout(200);await shot(p,'place-loading');
  const r=await p.evaluate(()=>({name:document.getElementById('placeName').textContent,sub:document.getElementById('placeSub').textContent,status:document.getElementById('status').hidden,scores:[...document.querySelectorAll('#cards .cell .v')].filter(x=>/\d/.test(x.textContent)).length,best:document.getElementById('bestNote').hidden}));
  assert.deepEqual(r,{name:'検査の移動先',sub:'札幌 ・ 標高 20m',status:false,scores:0,best:true});}],
 ['UX36 月丼はこれからを先に',{user:true,route:'#/plane',clock:'2026-11-27T20:00:00+09:00'},async p=>{
  await p.evaluate(()=>{AstroNotesTerrain.groundElevation=async()=>10;AstroNotesTerrain.elevations=async list=>list.map(()=>10);plane.op='dnfi1';return planeApply();});
  await p.waitForFunction(()=>plane.result);const r=await p.evaluate(()=>({now:Date.now(),spots:plane.result.spots.map(s=>({ended:s.ended,at:s.best.at+(s.best.windowMin||0)*30000})),text:document.getElementById('planeList').textContent}));
  await p.getByRole('button',{name:/候補/}).filter({visible:true}).first().click();await p.waitForTimeout(400);await shot(p,'plane');
  assert.ok(r.spots.length,'候補が無い');assert.ok(!/｜|nonN|dnfi/.test(r.text),'内部コードが出ている');
  assert.ok(r.spots.some(s=>s.ended)&&r.spots.some(s=>!s.ended),'終わった候補とこれからの候補が両方要る');assert.match(r.text,/（終了）/);for(const s of r.spots)assert.equal(s.at<r.now,s.ended);
  const flags=r.spots.map(s=>s.ended);assert.deepEqual(flags,[...flags].sort((a,b)=>a-b));console.log('  spots',JSON.stringify(flags));}],
 ['UX41 選んだ日時より前へ戻らない',{user:true,route:'#/iss',clock:'2026-09-30T00:00:00+09:00'},async p=>{
  await p.waitForFunction(()=>issUi.state!=='loading',null,{timeout:30000});
  const r=await p.evaluate(async()=>{const wait=async()=>{while(issUi.state==='loading')await new Promise(r=>setTimeout(r,50));},res=[];iss.body='moon';iss.rangeKm=300;
   issUi.at=Date.now();await issApply();await wait();res.push({n:iss.result.length,from:Date.now(),at:issUi.at,status:document.getElementById('issStatus').textContent});
   const last=Math.max(...iss.result.map(issEventAt));issUi.at=last-3600000;const chosen=issUi.at;await issApply();await wait();res.push({chosen,at:issUi.at,status:document.getElementById('issStatus').textContent});return res;});
  await shot(p,'iss');console.log('  iss',JSON.stringify(r));assert.ok(r[0].n,'候補が無い');assert.match(r[0].status,/^次の候補 \d+\/\d+ ・ 月を横切る/);assert.ok(r[1].at>=r[1].chosen-600000,'前へ戻った');assert.match(r[1].status,/^次の候補/);
  // 自動で移した時刻は起点にしない: 条件を変えて計算し直しても、元の日時から探す
  const re=await p.evaluate(async()=>{issSelectAt(Date.now());const now=issUi.at;const run=async()=>{await issApply();while(issUi.state==='loading')await new Promise(r=>setTimeout(r,50));};await run();const first=issUi.at;await run();return {now,first,second:issUi.at,anchor:issUi.anchor};});
  assert.ok(re.first>re.now&&re.anchor===re.now&&Math.abs(re.second-re.first)<600000,JSON.stringify(re));
  // 選び直しは「次の候補」と言わない。移した先が水の上だけの回なら、元の日時から次を選び直す
  const again=await p.evaluate(async()=>{const wait=async()=>{while(issUi.state==='loading')await new Promise(r=>setTimeout(r,50));},text=()=>document.getElementById('issStatus').textContent;
   issChooseEvent(0);await issApply();await wait();const same=text();
   const real=issStand;let n=0;issStand=async()=>n++===1?null:[];const all=[];const t=AstroNotesISS.transitsAsync;AstroNotesISS.transitsAsync=async(...a)=>{const rows=await t(...a);all.push(...rows.map(r=>r.at));return rows;};
   issUi.site=null;const first=iss.result.map(issEventAt);issUi.at=first[0]+3600000;const chosen=issUi.at;try{await issApply();await wait();}finally{issStand=real;AstroNotesISS.transitsAsync=t;}
   return {same,chosen,at:issUi.at,all,status:text()};});
  console.log('  again',JSON.stringify(again));assert.doesNotMatch(again.same,/次の候補/);assert.ok(again.at>again.chosen,'元の日時より前へ戻った');assert.ok(Math.abs(again.at-again.all[2])<1,'外れた回の次を選ぶ');assert.match(again.status,/^次の候補/);}],
 ['UX28 未確認の重なりを読み上げない',{user:true,route:'#/explore',clock:'2026-11-03T13:18:10+09:00'},async p=>{
  await p.evaluate(async()=>{await startupSessionReady;await AstroNotesAssets.ensureModels();groundAt=async()=>63;SkyMapUI.setObserver({name:'菅生ケ丘',latitude:35.5895,longitude:139.561,groundManualM:63,standAglM:1.5});});
  await p.waitForFunction(()=>!!SkyMapUI.selectionState()?.observer);await p.evaluate(()=>SkyMapUI.setTarget('skytree'));await p.waitForTimeout(500);
  await p.locator('#mapWsCardView').click();await p.waitForSelector('#aimLook [data-look-canvas]',{state:'visible',timeout:30000});await p.waitForTimeout(1500);await shot(p,'scene');
  const label=await p.locator('#aimLook [data-look-canvas]').getAttribute('aria-label');console.log('  aria',label);assert.ok(!/に重なる/.test(label),label);assert.match(label,/いまの図は/);
  assert.equal((await p.locator('#aimLook [data-look-at] .sub-line').textContent()).trim(),'');}],
 ];
 for(let i=0;i<jobs.length;i+=2)await Promise.all(jobs.slice(i,i+2).map(j=>check(...j)));
 await b.close();console.log(failed?`FAIL ${failed}`:'PASS all');process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
