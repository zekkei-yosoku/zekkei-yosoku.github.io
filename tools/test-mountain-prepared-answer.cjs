require('./no-open-meteo.cjs');  // テストのブラウザから Open-Meteo へ出さない
// 富士山の標準の条件は、レンズを設定してある端末でも、前もって探した答え（data/candidate-places/fuji/）がすぐ出る（2026-12-29）。
//   MOUNTAIN_ANSWER_BASE=http://127.0.0.1:8993/trial/index.html node tools/test-mountain-prepared-answer.cjs [chrome|webkit]
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const base=process.env.MOUNTAIN_ANSWER_BASE||'http://127.0.0.1:8993/trial/index.html',engine=process.argv[2]||'webkit',dir=path.resolve(__dirname,'../data/candidate-places/fuji');
const tools=['records','tower','diamond','pearl','skymap','multiscene'];
// 候補のある日を、配っているものから選ぶ（作り直して日がずれても通る）。
const name=fs.readdirSync(dir).filter(n=>n.startsWith('sun-')).sort().find(n=>JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir,n)))).result.rows.some(r=>Number.isFinite(r.quality.composition?.visibleFraction)));
const date=name.slice(4,14);
(async()=>{
 const browser=await (engine==='webkit'?webkit.launch():chromium.launch({channel:'chrome'}));
 try{
  for(const lens of [null,{on:true,mode:'manual',focal:600,sensor:'full',portrait:false}]){
   const context=await browser.newContext({viewport:{width:390,height:844},locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'});
   await context.addInitScript(([tools,lens])=>{sessionStorage.setItem('sorami.token',JSON.stringify({token:'synthetic',loginId:'mountain-answer',tools}));if(lens)localStorage.setItem('sorami.lens',JSON.stringify(lens));},[tools,lens]);
   await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(base).origin)return r.continue();
    if(!/zekkei-api|localhost:8787/.test(u.origin))return r.abort();
    return r.fulfill({headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},json:{allowed:true,tool:'skymap',loginId:'mountain-answer',tools,favorites:[],records:[],sightings:[],rev:1}});});
   const page=await context.newPage(),errors=[],read=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/candidate-places/fuji/'))read.push(r.url());});
   await page.goto(base+'#/explore');await page.waitForFunction(()=>typeof SkyMapUI==='object'&&!!SkyMapUI&&typeof AstroNotesCandidatePicker==='object');await page.evaluate(()=>startupSessionReady);
   await page.waitForFunction(()=>!document.getElementById('skyMapContent').hidden);
   await page.evaluate(date=>{SkyMapUI.setTarget('fuji');const s=document.getElementById('skyMapBody');s.value='sun';s.dispatchEvent(new Event('change',{bubbles:true}));SkyMapUI.setTime(Date.parse(date+'T12:00:00+09:00'));},date);
   await page.waitForTimeout(500);await page.evaluate(()=>document.dispatchEvent(new CustomEvent('astronotes-explore-open-sheet',{detail:{search:true}})));
   const label=lens?'レンズ600mm':'レンズなし';
   await page.waitForFunction(()=>{const b=document.getElementById('candidateSearchAction');return b?.dataset.state==='idle'&&b.hasAttribute('data-candidate-started')&&AstroNotesCandidatePicker.visibleRows().length>0;},null,{timeout:15000}).catch(()=>assert.fail(label+': 用意した答えが出ない'));
   assert.equal(read.length,1,label);
   // 山は自分の斜面も「隠すもの」に数えるので、見える割合を出さない。
   const text=await page.locator('#candidateUnifiedResults').innerText();assert.ok(text.length>20);assert.doesNotMatch(text,/見える部分/);assert.deepEqual(errors,[]);console.log('PASS',label,date);await context.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
