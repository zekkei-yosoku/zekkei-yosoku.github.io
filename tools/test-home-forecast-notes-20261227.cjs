require('./no-open-meteo.cjs');  // テストのブラウザから Open-Meteo へ出さない
// 2026-12-27 ホーム（出入りの日付・正午の輝面・方位図の濃さ・目盛りの端・最初の画面）と、予測（見どころの選び方・記号の説明）を実画面で確かめる。
//   NOTES_BASE=http://127.0.0.1:8993/ [NOTES_OUT=dir] [NOTES_WIDTH=390] [NOTES_THEME=light] NOTES_FORECAST=forecast.json node tools/test-home-forecast-notes-20261227.cjs [chrome|webkit]
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const base=process.env.NOTES_BASE||'http://127.0.0.1:8993/',engine=process.argv[2]||'webkit',out=process.env.NOTES_OUT||'',shotsOnly=!!process.env.NOTES_SHOTS_ONLY;
const width=Number(process.env.NOTES_WIDTH||390),theme=process.env.NOTES_THEME||'light',at='2026-12-27T14:13:00+09:00',forecast=JSON.parse(fs.readFileSync(process.env.NOTES_FORECAST,'utf8'));
(async()=>{
 const browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'chrome',headless:true}));let failed=0;
 async function check(name,route,fn,clock=at){
  // 高さ664はiPhoneのSafariで上下のバーを除いた見える範囲
  const context=await browser.newContext({viewport:{width,height:664},colorScheme:theme,locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(base).origin)return r.continue();
   return u.pathname==='/prediction'?r.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'},json:forecast}):r.abort();});
  const page=await context.newPage(),errors=require('./page-errors.cjs').collectPageErrors(page);page.setDefaultTimeout(20000);await page.clock.setFixedTime(new Date(clock));
  const shot=n=>out?page.screenshot({path:path.join(out,`${engine}-${width}-${theme}-${n}.png`)}):null;
  try{await page.goto(base+route);await page.waitForFunction(()=>typeof startupSessionReady!=='undefined');await page.evaluate(()=>startupSessionReady);await fn(page,shot);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'横にはみ出す');assert.deepEqual(errors,[]);console.log('PASS',name);}
  catch(e){failed++;console.log('FAIL',name,e.message.slice(0,400));await shot('fail');}
  await context.close();
 }
 const body=async(p,name)=>{await p.locator('.alm-switch button',{hasText:name}).click();await p.locator('#almanacDashboard[data-body='+({太陽:'sun',月:'moon',金星:'venus'}[name])+'] .alm-event-time').first().waitFor();await p.waitForTimeout(400);};
 const event=(p,kind)=>p.locator(`.alm-event[data-kind=${kind}]`).evaluate(e=>({label:e.querySelector('.alm-event-label').textContent,time:e.querySelector('.alm-event-time').textContent}));
 await Promise.all([
 check('ホームの月: 出入りの日付・正午の輝面・方位図','#/almanac',async(p,shot)=>{
  await body(p,'月');await shot('moon-top');await p.locator('.alm-compass').scrollIntoViewIfNeeded();await shot('moon-dome');if(shotsOnly)return;
  const rise=await event(p,'rise'),set=await event(p,'set');
  assert.equal(rise.label,'↑ 月の出 12/27');assert.equal(set.label,'↓ 月の入 12/27');assert.ok(set.time<rise.time,'この日は入が出より早い');
  // 週間表の同じ日の行と一致する（見出しの日付が本当にその時刻の日付か）
  const row=await p.locator('.alm-table tbody tr').first().locator('th,td').allTextContents();assert.deepEqual(row.slice(0,3),['12/27',rise.time,set.time]);
  assert.equal(await p.locator('.alm-table thead th').last().textContent(),'正午の輝面');
  // 週間表の輝面は各日の正午、上の輝面は選んだ時刻。どちらも天文計算の値と一致する
  const lit=await p.evaluate(t=>{const o={latitude:place.latitude,longitude:place.longitude,elevation:place.elevation||0},f=v=>(AstroNotesAstro.moon(v,o).illuminatedFraction*100).toFixed(1)+'%';
   return {noon:[0,1,2].map(n=>f(t+n*864e5)),now:f(Date.now()),table:[...document.querySelectorAll('.alm-table tbody tr')].slice(0,3).map(r=>r.lastElementChild.textContent),top:[...document.querySelectorAll('.alm-metric')].find(e=>/輝面/.test(e.textContent)).textContent};},Date.parse('2026-12-27T12:00:00+09:00'));
  assert.deepEqual(lit.table,lit.noon);assert.ok(lit.top.includes(lit.now),JSON.stringify(lit));assert.notEqual(lit.now,lit.noon[0],'正午と違う時刻で比べる');
  const next=await p.locator('.alm-table tbody tr').nth(1).locator('th,td').allTextContents();await p.locator('#almanacNext').click();
  await p.waitForFunction(()=>/12\/28/.test(document.querySelector('.alm-event-label').textContent));assert.deepEqual([(await event(p,'rise')).time,(await event(p,'set')).time],next.slice(1,3));
  // 方位図の線は背景に対して3:1以上（図形の下限）
  const ratio=await p.evaluate(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),bg=getComputedStyle(document.body).backgroundColor,ring=document.querySelector('.alm-compass>circle');
   const px=(...colors)=>{c.fillStyle='#fff';c.fillRect(0,0,1,1);for(const v of colors){c.fillStyle=v;c.fillRect(0,0,1,1);}return [...c.getImageData(0,0,1,1).data].slice(0,3);};
   const lum=v=>{const [r,g,b]=v.map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;},a=lum(px(bg)),b=lum(px(bg,getComputedStyle(ring).stroke));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});
  assert.ok(ratio>=3,'方位図の線の濃さ '+ratio.toFixed(2));}),
 ...(base.includes('/trial/')?[check('ホームの金星（試用版）: 出入りの日付','#/almanac',async p=>{
  await body(p,'金星');const rise=await event(p,'rise'),set=await event(p,'set');assert.equal(rise.label,'↑ 金星の出 12/27');assert.equal(set.label,'↓ 金星の入 12/27');
  // 選んだ日の0〜24時（日本時間）を、天文計算で直接求めた値と照合する
  const direct=await p.evaluate(t=>{const o={latitude:place.latitude,longitude:place.longitude,elevation:0},f=k=>AstroNotesBodies.riseSet('venus',t,t+864e5,o).filter(e=>e.kind===k).map(e=>AstroNotesHomeTime.timeRounded(e.at)).join(' / ');return [f('rise'),f('set')];},Date.parse('2026-12-27T00:00:00+09:00'));
  assert.deepEqual([rise.time,set.time],direct);
  const row=await p.locator('.alm-table tbody tr').first().locator('th,td').allTextContents();assert.deepEqual(row.slice(0,3),['12/27',rise.time,set.time]);assert.equal(await p.locator('.alm-table thead th').last().textContent(),'正午の輝面');})]:[]),
 check('ホームの太陽: 最初の画面で出入りの時刻が見える','#/almanac',async(p,shot)=>{
  await body(p,'太陽');await shot('sun-top');if(shotsOnly)return;assert.equal((await event(p,'rise')).label,'↑ 日の出');
  // ホーム画面に置いたアイコンから開いた時の高さ。Safariのバーが出ている664では、絵と節気だけで埋まるので求めない
  await p.setViewportSize({width,height:844});await p.waitForTimeout(300);await shot('sun-844');
  for(const name of ['月','太陽']){await body(p,name);const see=await p.evaluate(()=>({time:Math.max(...[...document.querySelectorAll('.alm-event-time')].map(e=>e.getBoundingClientRect().bottom)),bar:document.getElementById('almanacFooter').getBoundingClientRect().top}));
   console.log('  '+name+'の出入りの時刻の下端とバーの上端',JSON.stringify(see));assert.ok(see.time<=see.bar,name+'の時刻がバーに隠れる '+JSON.stringify(see));}
  // 目盛りの文字は途中で切れたまま出さない（端に来たら文字ごと消す）
  for(const move of [0,13,29]){await p.locator('#almanacTrack .sky-map-timeline').evaluate((e,x)=>{e.scrollLeft+=x;},move);await p.waitForTimeout(250);
   const cut=await p.evaluate(()=>{const root=document.querySelector('#almanacTrack .sky-map-timeline'),b=root.getBoundingClientRect(),shown=[...root.querySelectorAll('.sky-timeline-label')].filter(e=>getComputedStyle(e).visibility!=='hidden').map(e=>({t:e.textContent,r:e.getBoundingClientRect()})).filter(({r})=>r.right>b.left&&r.left<b.right);
    return {n:shown.length,cut:shown.filter(({r})=>r.left<b.left-.5||r.right>b.right+.5).map(x=>x.t)};});
   assert.ok(cut.n>=3,'目盛りが少なすぎる '+cut.n);assert.deepEqual(cut.cut,[],'切れた目盛り');}}),
 check('予測: 見どころの選び方と記号は、押した時だけ出て、描き直しても開いたまま','#/',async(p,shot)=>{
    await p.locator('#bestNote strong').waitFor();await shot('forecast');if(shotsOnly)return;
  const why=p.locator('.best-why'),key=p.locator('.mxkey');for(const d of [why,key])assert.equal(await d.evaluate(e=>e.open),false,'最初は閉じている');
  for(const d of [why,key]){await d.locator('summary').focus();await p.keyboard.press('Enter');assert.equal(await d.evaluate(e=>e.open),true);
   await p.evaluate(()=>render());assert.equal(await d.locator('summary').evaluate(e=>e===document.activeElement),true,'描き直しで焦点を失わない');}
  await shot('forecast-open');
  assert.match(await why.innerText(),/この先14日[\s\S]*信頼度Bは6点、Cは16点を引いて/);assert.match(await key.innerText(),/A 評価はほぼ動きません[\s\S]*青い枠[\s\S]*予測なし・対象外/);
  await p.evaluate(()=>render());for(const d of [why,key])assert.equal(await d.evaluate(e=>e.open),true,'描き直しで閉じない');
  await why.locator('summary').click();await p.evaluate(()=>render());assert.equal(await why.evaluate(e=>e.open),false,'閉じたら閉じたまま');
  // 次の回は読み上げでも分かる。終わった回には枠を付けない
  assert.ok(await p.evaluate(()=>{const n=[...document.querySelectorAll('#cards .cell.next')];return n.length>0&&n.every(e=>/次の回/.test(e.textContent)&&!e.classList.contains('past'));}));
  assert.equal(await p.evaluate(()=>/class="cell[^"]* next/.test(renderMatrix(Object.keys(weeks),Date.now()+60*864e5))),false,'すべて終わった表に青枠が残る');
  // 候補がない時と、低い評価しかない時も説明を開ける
  for(const kind of ['none','poor']){await p.evaluate(k=>{const best=k==='none'?null:{id:'sunset',u:{evaluation:{rank:{key:'poor'}}}};renderBestNote(best,Date.now());},kind);await why.evaluate(e=>{e.open=false;});await why.locator('summary').click();assert.match(await why.innerText(),kind==='none'?/判断できる予測がありません[\s\S]*この先14日/:/見どころはなさそう[\s\S]*この先14日/);}
  // 名前を途中で切らない。見本の予報にはダイヤモンドダストの行が無いので、全現象が並ぶ読み込み中の表で見る
  const names=await p.evaluate(()=>{document.getElementById('cards').innerHTML=renderSkeleton(Date.now());return [...document.querySelectorAll('.mxrail .nm')].map(e=>{const r=document.createRange();r.selectNodeContents(e);const t=r.getBoundingClientRect(),row=e.closest('.mxrow').getBoundingClientRect(),rail=e.closest('.mxrail').getBoundingClientRect();return {n:e.textContent,fits:t.right<=rail.right+.5&&t.top>=row.top&&t.bottom<=row.bottom};});});
  await p.locator('.mxrail .nm').last().scrollIntoViewIfNeeded();await shot('forecast-names');
  assert.ok(names.some(x=>x.n==='ダイヤモンドダスト'));assert.deepEqual(names.filter(x=>!x.fits),[]);},forecast.asOf),
 ]);
 await browser.close();if(failed)process.exit(1);
})();
