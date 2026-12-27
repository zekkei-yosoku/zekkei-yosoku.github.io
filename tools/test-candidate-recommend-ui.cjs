// 探すの一覧: 上におすすめ最大3件、残りは「ほかの候補」に畳む（2026-12-27）。部品だけを実ブラウザで確かめ、通信はしない。
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),read=f=>JSON.parse(fs.readFileSync(path.join(root,'data',f),'utf8'));
const calendar=read('aim-viewpoints.json').places.find(p=>p.access?.holidayCalendar).access.holidayCalendar;
(async()=>{
 await Promise.all([['chrome',chromium,390],['webkit',webkit,320]].map(async([name,type,width])=>{
  const browser=await type.launch(name==='chrome'?{channel:'chrome',headless:true}:{headless:true});
  try{
   const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.setContent('<style>:root{--accent:#a00}body{font:16px sans-serif;margin:8px}button{box-sizing:border-box}.list-item{width:100%}</style><div id="exploreNewPlaces"><div id="recentCandidates"><div id="registered"></div><div id="additionalCandidateResults"></div></div></div>');
   for(const f of ['astronotes-core.js','astronotes-library.js','src/features/candidates/recommend.js','src/features/candidates/candidate-picker.js'])await page.addScriptTag({path:path.join(root,f)});
   await page.evaluate(async({hours,stations,calendar})=>{
    window.start=Date.parse('2027-01-20T00:00:00+09:00');window.picks=[];
    window.plan={body:'moon',target:{id:'skytree',name:'東京スカイツリー',latitude:35.710063,longitude:139.8107},at:start,owner:'fixture'};
    window.AstroNotesCandidateDiscovery={day:t=>Math.floor((t+32400000)/86400000)*86400000-32400000};window.AstroNotesBodies={ensure:async()=>{}};
    window.labels={hours,stations,calendar};const map={setOverlay(){},onPick(){},open(){},redraw(){},project:()=>[0,0]};AstroNotesCandidatePicker.configure({createMapView:()=>map,loadLabels:async()=>window.labels,labelsSnapshot:()=>window.labels});
    const row=(id,hour,latitude,longitude,o={})=>({id,place:{name:id,id,latitude,longitude,elevation:5,eyeHeightAGL:1.5},placeKind:'park',event:{at:start+hour*3600000,altitude:10},...o.row,
     quality:{photographyClass:'normal',visibility:'model-clear',targetAngleDeg:o.angle??5,composition:{visibleFraction:o.seen??1,cleanSky:.6,rise:.5,score:.7},...o.quality}});
    const site=(id,sourceId,hour,latitude,longitude)=>row(id,hour,latitude,longitude,{quality:{surveyed:true},row:{sourceEvidence:{kind:'surveyed-viewpoint',sourceId,heightM:60,reference:'height-above-local-ground'}}});
    window.rows=[row('足元',12,35.7095,139.8120,{angle:69}),row('足元だけ見える',12.5,35.7300,139.8000,{seen:.2}),row('川沿い',13,35.7003,139.7905),row('川沿いの隣',13.2,35.7040,139.7908),
     row('遠い公園',14,35.7445,139.8990),row('駅から遠い山',15,35.5000,139.2000),site('展望室（開館中）','AN20261107-001',16,35.6896,139.6917),site('展望室（閉館後）','AN20261107-001',23,35.6897,139.6917),site('展望室（未確認）','AN20261107-142',16.5,35.6620,139.6988)];
    window.show=async list=>{const box=document.getElementById('registered');box.replaceChildren(...list.map(r=>{const b=document.createElement('button');b.className='list-item';b.textContent=r.place.name;b.onclick=()=>picks.push(r.id);return b;}));
     await AstroNotesCandidatePicker.registerRegistered(box,list,plan,()=>true);};
    AstroNotesCandidatePicker.mount(document.getElementById('recentCandidates'),plan);await show(rows);
   },{hours:read('candidate-facility-hours.json'),stations:read('candidate-stations.json'),calendar});
   const list=page.locator('#candidateUnifiedResults'),names=()=>list.locator('.list-item:visible [data-candidate-place]').allTextContents(),toggle=page.locator('#candidateOthersToggle');
   const top=await names();assert.equal(top.length,3,name+': '+top);
   assert(!top.some(n=>['足元だけ見える','展望室（未確認）','展望室（閉館後）'].includes(n)),top.join());assert(!(top.includes('川沿い')&&top.includes('川沿いの隣')));assert(top.includes('展望室（開館中）'));
   assert.equal(await list.locator('h3').innerText(),'おすすめ');assert.match(await toggle.innerText(),/ほかの候補 5件/);assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert.match(await page.locator('[data-filter-status]').innerText(),/その時刻に入れない施設1か所は除いています/);
   const advice=await list.locator('.list-item').filter({hasText:'展望室（開館中）'}).locator('[data-candidate-advice]').innerText();assert.match(advice,/都庁前駅から直線で約\d+m/);assert.match(advice,/注意：22:00まで（入場21:30まで）・三脚不可/);
   for(const i of [0,1,2])assert((await list.locator('.list-item:visible').nth(i).locator('[data-candidate-advice-kind=reason]').count())===1);
   assert(await list.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'横にはみ出さない');assert((await toggle.boundingBox()).height>=44);
   // 地図などへ渡す並びは、おすすめ→ほかの候補（時刻順）
   assert.deepEqual((await page.evaluate(()=>AstroNotesCandidatePicker.visibleRows().map(r=>r.id))).slice(0,3),top);
   await toggle.focus();await page.keyboard.press('Enter');assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert(await toggle.evaluate(n=>n===document.activeElement));
   const rest=(await names()).slice(3);assert.equal(rest.length,5);const hour=await page.evaluate(()=>Object.fromEntries(rows.map(r=>[r.id,r.event.at])));assert.deepEqual(rest,[...rest].sort((a,b)=>hour[a]-hour[b]),'ほかの候補は時刻順');
   assert.match(await list.locator('.list-item').filter({hasText:'展望室（未確認）'}).innerText(),/注意：利用時間は要確認/);
   await page.screenshot({path:path.join(process.env.OUT||'/tmp',name+'-candidate-recommend.png'),fullPage:true});
   // 開いたまま描き直しても閉じない。行と要素は使い回し、フォーカスも残る。
   const node=list.locator('.list-item:visible').nth(4);await node.focus();await page.evaluate(()=>AstroNotesCandidatePicker.apply());assert(await node.evaluate(n=>n===document.activeElement));assert.equal((await names()).length,8);
   await toggle.click();assert.deepEqual(await names(),top);
   // 畳んだ中の行を選んでも元の候補が渡り、次に描くと見える
   await page.evaluate(id=>[...document.querySelectorAll('#candidateUnifiedResults .list-item')].find(n=>n.textContent.includes(id)).click(),rest[0]);assert.equal(await page.evaluate(()=>picks.at(-1)),rest[0]);
   await page.evaluate(()=>AstroNotesCandidatePicker.apply());assert((await names()).includes(rest[0]),'選んだ候補を畳んだままにしない');
   // 地図で「ほかの候補」を選んで一覧へ戻ると、その行が見えている
   if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();assert.equal((await names()).length,3);
   await page.locator('#candidateMapToggle').click();assert.match(await page.locator('#candidateMapChoice option').first().textContent(),new RegExp('^1\\. '+top[0].replace(/[（）]/g,'.')));
   const far=await page.locator('#candidateMapChoice option').last().getAttribute('value');await page.locator('#candidateMapChoice').selectOption(far);await page.locator('#candidateMapToggle').click();
   assert.equal((await names()).length,8,'地図で選んだ行を畳んだままにしない');
   // 絞り込みの結果からも選ぶ。並べ替えは「ほかの候補」に効く。
   await page.evaluate(()=>{const s=document.getElementById('candidateSort');s.value='name';s.dispatchEvent(new Event('change',{bubbles:true}));});await page.waitForTimeout(50);
   const byName=await names();assert.deepEqual(byName.slice(0,3),top);
   await page.evaluate(()=>{const s=document.getElementById('candidateSort');s.value='name-desc';s.dispatchEvent(new Event('change',{bubbles:true}));});await page.waitForTimeout(50);
   assert.deepEqual((await names()).slice(3),byName.slice(3).reverse());
   // 時間・駅のデータが読めなくても候補は選べ、展望室はおすすめに入れない
   await page.evaluate(async()=>{window.labels={};AstroNotesCandidatePicker.reset();AstroNotesCandidatePicker.mount(document.getElementById('recentCandidates'),plan);await show(rows);});
   const bare=await names();assert.equal(bare.length,3);assert(!bare.some(n=>n.startsWith('展望室')),bare.join());assert.match(await toggle.innerText(),/6件/);
   // 3件以下の一覧は畳まない。おすすめが無ければ見出しも出さない。
   await page.evaluate(async()=>{AstroNotesCandidatePicker.reset();AstroNotesCandidatePicker.mount(document.getElementById('recentCandidates'),plan);await show(rows.slice(1,4));});assert.equal((await names()).length,3);
   await page.evaluate(async()=>{AstroNotesCandidatePicker.reset();AstroNotesCandidatePicker.mount(document.getElementById('recentCandidates'),plan);await show(rows.slice(1,2));});
   assert.deepEqual(await names(),['足元だけ見える']);assert.equal(await list.locator('h3').count()+await toggle.count(),0);
   assert.deepEqual(errors,[]);console.log(name+': おすすめ3件・ほかの候補・利用時間・データ欠落 passed',top.join(' / '));
  }finally{await browser.close();}
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
