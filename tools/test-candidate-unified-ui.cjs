// Isolated real-browser presentation checks; map port is instrumented, no app/API traffic.
require('./explore-open-conditions.cjs'); // 2026-11-26 探すは地図の段で始まる。検索の段を確かめるため入口で撮影条件を開く
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 for(const [name,type]of [['chrome',chromium],['webkit',webkit]]){
  const browser=await type.launch(name==='chrome'?{channel:'chrome',headless:true}:{headless:true});
  try{
   const page=await browser.newPage({viewport:{width:name==='chrome'?390:320,height:844},colorScheme:name==='chrome'?'light':'dark'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.setContent('<style>body{font:16px sans-serif}.mapzoom{position:absolute;right:5px;bottom:5px}button,select{box-sizing:border-box}dialog{width:calc(100% - 40px);max-height:90vh;overflow:auto}.list-item{width:100%}</style><dialog open id="placeSheet"><div id="recentCandidates" role="tabpanel"><div id="registered"></div><div id="additionalCandidateResults"></div></div></dialog>');
   await page.addScriptTag({path:path.resolve(__dirname,'../astronotes-core.js')});await page.addScriptTag({path:path.resolve(__dirname,'../astronotes-library.js')});await page.addScriptTag({path:path.resolve(__dirname,'../src/features/candidates/recommend.js')});await page.addScriptTag({path:path.resolve(__dirname,'../src/features/candidates/candidate-picker.js')});
   await page.evaluate(async()=>{
    window.live={registered:true,additional:true};window.picks=[];window.labelCalls=0;window.mapCalls={create:0,open:0};
    const start=Date.parse('2026-11-05T00:00:00+09:00');window.testPlan={body:'moon',target:{id:'custom',name:'任意の建物',latitude:35.72,longitude:139.78},at:start,owner:'fixture'};
    window.AstroNotesCandidateDiscovery={day:t=>Math.floor((t+32400000)/86400000)*86400000-32400000};
    window.AstroNotesBodies={ensure:async()=>{}};window.AstroNotesCandidateComposition={windowEvents:()=>[{at:start+12*3600000,kind:'rise'},{at:start+18*3600000,kind:'set'}]};
    const mapFactory=ids=>{mapCalls.create++;const cv=document.getElementById(ids.canvas);let overlay;const project=(lat,lon)=>[(lon-139.70)*2000+30,180-(lat-35.68)*2000];const api={setOverlay:f=>overlay=f,onPick:f=>window.mapPick=f,open:()=>{mapCalls.open++;api.redraw();},redraw:()=>{cv.width=cv.clientWidth;cv.height=cv.clientHeight;if(overlay)overlay(cv.getContext('2d'),{project,width:cv.clientWidth,height:cv.clientHeight});},project};return api;};
    AstroNotesCandidatePicker.configure(async()=>{labelCalls++;return {facilities:{features:[]}};});AstroNotesCandidatePicker.configure({createMapView:mapFactory});
    const row=(name,kind,photo,hour,lat,height=20,eye=2)=>({place:{name,id:name,latitude:lat,longitude:139.73,elevation:height,eyeHeightAGL:eye,decks:[]},placeKind:kind,quality:{photographyClass:photo},rank:kind==='park'?99:0,event:{at:start+hour*3600000},assumedObserver:{latitude:lat,longitude:139.73,elevation:height,eyeM:eye}});
    window.registeredRows=[row('登録歩道','road','normal',12.1,35.68),row('記録だけの公園','park','unknown',12.2,35.69)];window.additionalRows=[row('新規公園','park','normal',12.3,35.70,25,4),row('条件付き広場','plaza','conditional',18,35.71)];
    additionalRows[0].quality.visibility='unknown';additionalRows[0].frame={status:'unknown'};
    window.before=JSON.stringify([registeredRows,additionalRows]);
    const render=(id,rows)=>{const box=document.getElementById(id);for(const r of rows){const b=document.createElement('button');b.className='list-item';b.textContent=r.place.name;b.onclick=()=>{if(live[id==='registered'?'registered':'additional'])picks.push(structuredClone(r));};box.append(b);}return box;};
    // An immediate registered result may precede the adapter's frame-based mount.
    await AstroNotesCandidatePicker.registerRegistered(render('registered',registeredRows),registeredRows,testPlan,()=>live.registered);
    AstroNotesCandidatePicker.mount(document.getElementById('recentCandidates'),testPlan);
    await AstroNotesCandidatePicker.registerAdditional(render('additionalCandidateResults',additionalRows),additionalRows,testPlan,()=>live.additional);
   });
   const rows=page.locator('#candidateUnifiedResults .list-item:visible'),names=()=>rows.evaluateAll(ns=>ns.map(n=>n.children[0].textContent));
   // 2026-11-11 ユーザー「並びのデフォルトを時刻順で」「列を1つ足す」: the list opens in time order with an angle column; おすすめ順 is one tap away.
   assert.deepEqual(await names(),['登録歩道','記録だけの公園','新規公園','条件付き広場']);
   assert.deepEqual(await page.locator('[data-candidate-sort]').evaluateAll(ns=>ns.map(n=>n.dataset.label)),['地点','時刻','種類','角度']);
   assert.equal(await rows.filter({hasText:'新規公園'}).locator('[data-candidate-uncertainty]').innerText(),'見通し未確認 ・ 全体の画角未確認');assert.equal(await rows.filter({hasText:'登録歩道'}).locator('[data-candidate-uncertainty]').count(),0);
   await page.locator('[data-candidate-recommended]').click();assert.deepEqual(await names(),['新規公園','登録歩道','条件付き広場','記録だけの公園']);
   await page.locator('[data-candidate-sort=time]').click();assert.deepEqual(await names(),['登録歩道','記録だけの公園','新規公園','条件付き広場']);
   await page.locator('[data-candidate-sort=time]').click();assert.equal((await names())[0],'条件付き広場');
   await page.locator('[data-candidate-recommended]').click();assert.equal((await names())[0],'新規公園');
   await page.locator('#candidateKindFilter').selectOption('park');await page.waitForFunction(()=>document.querySelector('[data-filter-status]').textContent.startsWith('2 / 4'));assert.deepEqual(await names(),['新規公園','記録だけの公園']);
   await page.locator('#candidateKindFilter').selectOption('all');await page.waitForFunction(()=>document.querySelector('[data-filter-status]').textContent.startsWith('4 / 4'));
   const loadCount=await page.evaluate(()=>labelCalls);const scrollBefore=await page.evaluate(()=>{const panel=document.getElementById('recentCandidates');panel.style.maxHeight='400px';panel.style.overflowY='auto';panel.scrollTop=60;return panel.scrollTop;});await page.locator('#candidateMapToggle').click();assert.equal(await page.locator('#candidateMapPanel').isVisible(),true);assert.equal(await page.locator('#candidateUnifiedResults').isVisible(),false);
   assert.equal(await page.locator('#candidateMapChoice option').count(),4);assert((await page.locator('#candidateMapDetail').innerText()).includes('29.0m'));assert.equal(await page.evaluate(()=>picks.length),0);assert.equal(await page.evaluate(()=>labelCalls),loadCount);
   assert((await page.locator('#candidateMapDetail').innerText()).includes('見通し未確認 ・ 全体の画角未確認'));
   const expected=await page.evaluate(()=>additionalRows[0]);await page.locator('#candidateMapUse').click();assert.deepEqual(await page.evaluate(()=>picks[0]),expected);
   await page.locator('#candidateMapToggle').click();await page.waitForFunction(top=>document.getElementById('recentCandidates').scrollTop===top,scrollBefore);assert.deepEqual(await names(),['新規公園','登録歩道','条件付き広場','記録だけの公園']);
   await page.locator('#candidateMapToggle').click();assert.equal(await page.evaluate(()=>mapCalls.create),1);
   await page.evaluate(()=>live.additional=false);await page.locator('#candidateMapUse').click();assert.equal(await page.evaluate(()=>picks.length),1);assert((await page.locator('#candidateMapDetail').innerText()).includes('条件が変わりました'));
   await page.evaluate(()=>AstroNotesCandidatePicker.apply());await page.waitForFunction(()=>document.querySelector('[data-filter-status]').textContent.startsWith('2 / 2'));assert.equal(await page.locator('#candidateMapChoice option').count(),2);
   await page.locator('#candidateMapToggle').click();await page.locator('#candidateTimeFilter').selectOption('set');await page.waitForFunction(()=>document.querySelector('[data-filter-status]').textContent.startsWith('0 / 2'));assert.equal(await rows.count(),0);assert.equal(await page.locator('#candidateMapToggle').isDisabled(),true);
   await page.locator('#candidateTimeFilter').selectOption('all');await page.waitForFunction(()=>document.querySelector('[data-filter-status]').textContent.startsWith('2 / 2'));
   assert.equal(await page.evaluate(()=>JSON.stringify([registeredRows,additionalRows])===before),true);
   await page.evaluate(()=>AstroNotesCandidatePicker.unregister(document.getElementById('registered')));await page.waitForFunction(()=>document.querySelectorAll('#candidateUnifiedResults .list-item').length===0);assert.equal(await rows.count(),0);
   const projection=await page.evaluate(async()=>{
    AstroNotesCandidatePicker.reset();const host=document.getElementById('registered');host.replaceChildren();const displayed=[];
    const raw={place:{id:'projected',name:'projection',subtitle:'known address',latitude:35.69,longitude:139.73,elevation:20,eyeHeightAGL:1.5},record:{result:'partial'},heightSearch:true,event:{at:testPlan.at+3600000,targetAltitude:7}};
    await AstroNotesCandidatePicker.renderRecorded(host,[raw],testPlan,{compact:false,select:()=>{},decorate:(button,row,plan,display)=>displayed.push(display)});
    const fields=n=>({address:n.querySelector('[data-candidate-address]')?.textContent,angle:n.querySelector('[data-candidate-angle]')?.textContent,spatial:n.querySelector('[data-candidate-spatial]')?.textContent,uncertainty:n.querySelector('[data-candidate-uncertainty]')?.textContent});
    const before=fields(host.querySelector('button'));await AstroNotesCandidatePicker.registerRegistered(host,displayed,testPlan,()=>true);
    return {before,after:fields(document.querySelector('#candidateUnifiedResults .list-item'))};
   });
   assert.deepEqual(projection.after,projection.before);assert.equal(projection.after.address,'known address');assert.equal(projection.after.angle,'7°');assert(projection.after.spatial);assert(projection.after.uncertainty);
   const contextResult=await page.evaluate(async()=>{
    AstroNotesCandidatePicker.reset();const host=document.getElementById('registered'),cache=new Map(),waiting=[];let calls=0;
    const key=p=>p.latitude+','+p.longitude;
    AstroNotesCandidatePicker.configure({placeContext:{peek:p=>cache.get(key(p)),read:p=>{calls++;return new Promise(resolve=>waiting.push(()=>{const v={kind:'road'};cache.set(key(p),v);resolve(v);}));}}});
    const raw=name=>({place:{id:name,name,latitude:name==='A'?35.7:35.71,longitude:139.75,elevation:20,eyeHeightAGL:1.5},event:{at:testPlan.at}});
    const a=raw('A'),b={...raw('B'),placeKind:'park'},before=JSON.stringify(a);
    await AstroNotesCandidatePicker.renderRecorded(host,[a],testPlan,{select:()=>{}});
    const painted=host.querySelector('button').textContent.includes('種類未確認');
    await new Promise(r=>setTimeout(r,20));
    await AstroNotesCandidatePicker.renderRecorded(host,[b],testPlan,{select:()=>{}});
    waiting.shift()();await new Promise(r=>setTimeout(r,20));
    const staleRejected=host.querySelector('[data-candidate-place]').textContent==='B'&&host.querySelector('[data-place-kind]').textContent==='公園';
    await AstroNotesCandidatePicker.renderRecorded(host,[a],testPlan,{select:()=>{}});
    const reused=host.querySelector('[data-place-kind]').textContent==='道路・歩道';
    const c={...raw('C'),place:{...raw('C').place,latitude:35.72}};
    await AstroNotesCandidatePicker.renderRecorded(host,[c],testPlan,{select:()=>{}});
    const button=host.querySelector('button');button.focus();await new Promise(r=>setTimeout(r,20));waiting.shift()();await new Promise(r=>setTimeout(r,20));
    const enhanced=host.querySelector('[data-place-kind]').textContent==='道路・歩道'&&host.querySelector('button')===button&&document.activeElement===button;
    return {painted,staleRejected,reused,enhanced,calls,unchanged:JSON.stringify(a)===before};
   });
   assert.deepEqual(contextResult,{painted:true,staleRejected:true,reused:true,enhanced:true,calls:2,unchanged:true});
   const primitives=fs.readFileSync(path.resolve(__dirname,'../src/ui/visual-primitives.js'),'utf8');
   await page.addScriptTag({content:primitives.slice(0,primitives.indexOf('// E185'))});
   const layouts=await page.evaluate(async()=>{
    const panel=document.getElementById('recentCandidates'),wrap=document.createElement('div');panel.before(wrap);wrap.append(panel);
    AstroNotesCandidatePicker.configure({placeContext:null,angleIcons:{up:UI_ICONS.angleUp,down:UI_ICONS.angleDown,level:UI_ICONS.angleLevel}});
    const output=[];
    for(const [rowCompact,panelCompact]of [[true,false],[false,true]]){
     AstroNotesCandidatePicker.reset();wrap.id=panelCompact?'exploreNewPlaces':'';
     const cache=new Map(),waiting=[];let readReady=null;
     const key=p=>p.latitude+','+p.longitude;
     AstroNotesCandidatePicker.configure({placeContext:{peek:p=>cache.get(key(p)),read:p=>new Promise(resolve=>{waiting.push({p,resolve});readReady?.();readReady=null;})}});
     const host=document.getElementById('registered');host.replaceChildren();
     const rows=[6,0,null].map((a,i)=>({place:{id:'layout-'+i,name:'Layout '+i,latitude:35.6+i*.01,longitude:139.8},quality:{targetAngleDeg:a,visibility:'unknown'},event:{at:testPlan.at+i*60000}}));
     await AstroNotesCandidatePicker.renderRecorded(host,rows,testPlan,{compact:rowCompact,aggregate:false,select(){}});
     const original=host.querySelector('button'),label=original.querySelector('[data-angle-label]'),svg=original.querySelector('[data-angle-icon] svg');
     await AstroNotesCandidatePicker.registerRegistered(host,rows,testPlan,()=>true);
     for(let i=0;i<rows.length;i++){
      if(!waiting.length)await new Promise(resolve=>readReady=resolve);
      const w=waiting.shift(),value={kind:'road'};cache.set(key(w.p),value);w.resolve(value);
     }
     await new Promise(resolve=>setTimeout(resolve,0));
     original.focus();await AstroNotesCandidatePicker.apply();
     const list=document.getElementById('candidateUnifiedResults');
     output.push({rowCompact,texts:[...list.querySelectorAll('[data-candidate-angle]')].map(c=>c.textContent),
      hidden:[...list.querySelectorAll('[data-candidate-angle]')].map(c=>c.hidden),glyphs:[...list.querySelectorAll('[data-angle-icon] svg')].map(s=>s.dataset.pictogram),
      kinds:[...list.querySelectorAll('[data-place-kind]')].map(c=>c.textContent),
      stable:original===list.querySelector('button')&&label===original.querySelector('[data-angle-label]')&&svg===original.querySelector('[data-angle-icon] svg')&&document.activeElement===original});
    }
    return output;
   });
   assert.deepEqual(layouts.map(r=>r.texts),[['仰角 6°','水平 0°','—'],['6°','0°','—']]);
   assert.deepEqual(layouts.map(r=>r.hidden),[[false,false,true],[false,false,false]]);
   assert(layouts.every(r=>r.stable&&r.glyphs.join()==='angle-up,angle-level'));
   assert(layouts.every(r=>r.kinds.every(k=>k==='道路・歩道')));
   assert.deepEqual(errors,[]);console.log(name+': unified ranking, sort, filter, map, exact selection, stale generation, data immutability passed');
  }finally{await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
