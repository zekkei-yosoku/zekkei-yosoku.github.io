// 「候補を探す」の答えを前もって探し、data/candidate-answers/ に書く（2026-12-28、ユーザー「太陽の条件も30秒以内にして」「全部最後まで」）。
// 配るのと同じ画面を Chrome で開き、標準の条件のまま1日ずつ探す。読み込んだ地図は CACHE_DIR に残して使い回す（既定は OS の一時フォルダ）。
// 情報を読めなかった日・待ち切れなかった日・確かめきれなかった日は書かない（その日は画面が今までどおり探す）。先に ./bump.sh を済ませておく。
// 使い方: node tools/build-candidate-answers.cjs [--from 2026-12-28] [--days 180] [--jobs 4] [--sets skytree-sun,…]
//   同じ版で作ってある日は飛ばす。期間の外になった日は消す。
//   --verify 24  版が変わった時、作ってある日から等間隔に選んで探し直し、全部同じなら版だけ書き換える（違えば何も書かずに失敗）。
//                抜き取りなので、答えが変わるはずのない整理だけに使う。候補の選び方や計算・地図データを変えた時は作り直す。
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {chromium}=require('playwright'),W=path.resolve(__dirname,'..')+'/',OUT=W+'data/candidate-answers/';
require(W+'astronotes-core.js');const P=require(W+'src/features/candidates/prepared-answers.js'),{Jst}=globalThis.AstroNotes;
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1];},DAY=86400000;
const today=Jst.date(Date.now()),from=arg('from',today),days=Number(arg('days',180)),jobs=Number(arg('jobs',4)),verify=Number(arg('verify',0));
const sets=arg('sets','skytree-sun,skytree-moon,tokyotower-sun,tokyotower-moon').split(',');
const dates=Array.from({length:days},(_,n)=>Jst.date(Date.parse(from+'T00:00:00+09:00')+n*DAY));
const cacheDir=process.env.CACHE_DIR||path.join(os.tmpdir(),'astronotes-answers-cache');fs.mkdirSync(cacheDir,{recursive:true});
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'};
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),pause=ms=>new Promise(r=>setTimeout(r,ms));
let fetched=0,hits=0,active=0;const waiting=[],loading=new Map(),failures=new Map();
// 取り寄せは全体で12本まで。失敗はどの画面で起きたかを数え、その日の答えを採らない。
async function slot(work){while(active>=12)await new Promise(r=>waiting.push(r));active++;try{return await work();}finally{active--;waiting.shift()?.();}}
async function tile(url,range){
 const file=path.join(cacheDir,crypto.createHash('sha1').update(url+'|'+range).digest('hex'));
 try{const raw=fs.readFileSync(file);hits++;return {status:raw.readUInt16BE(0),body:raw.subarray(2)};}catch{/* まだ無い */}
 if(!loading.has(file))loading.set(file,slot(async()=>{
  let absent=0,answered=false;
  for(let attempt=0;;attempt++)try{
   answered=false;const r=await fetch(url,{headers:range?{Range:range}:{},signal:AbortSignal.timeout(30000)});
   // 「無い」は一時的な不調でも返るので、間を置いて404が2回続いた時だけ、無い地図として覚える。
   answered=true;absent=r.status===404?absent+1:0;if(!r.ok&&absent<2)throw Error('http '+r.status);
   // 一部分だけ頼んだ時に全体や別の部分が返ると、違う場所の木の高さとして読まれる。
   if(range&&r.ok&&(r.status!==206||!(r.headers.get('content-range')||'').startsWith('bytes '+range.slice(6)+'/')))throw Error('range');
   const body=r.ok?Buffer.from(await r.arrayBuffer()):Buffer.alloc(0),[from,to]=range?range.slice(6).split('-').map(Number):[];if(range&&r.ok&&body.length!==to-from+1)throw Error('range');
   const head=Buffer.alloc(2);head.writeUInt16BE(r.status,0);fetched++;
   fs.writeFileSync(file+'.tmp',Buffer.concat([head,body]));fs.renameSync(file+'.tmp',file);return {status:r.status,body};
  }catch(e){if(!answered)absent=0;if(attempt>=3)throw e;await pause(1500*(attempt+1));}
 }).finally(()=>loading.delete(file)));
 return loading.get(file);
}
// 画面へ配る data/ が欠けていれば、以後の日もすべて書かない（配信物を直してからやり直す）。
const lost=new Set();
const server=http.createServer(async(q,r)=>{
 const u=new URL(q.url,'http://localhost');
 if(u.pathname==='/__tile'){
  const page=u.searchParams.get('p');
  try{const t=await tile(u.searchParams.get('u'),q.headers.range||'');r.writeHead(t.status,{'content-type':'application/octet-stream'});return r.end(t.body);}
  catch{failures.set(page,(failures.get(page)||0)+1);r.writeHead(502);return r.end();}
 }
 const name=path.normalize(decodeURIComponent(u.pathname)).replace(/^\/+/,'')||'index.html',file=W+name;
 // 自分が作っている答えは読ませない（いつも本当に探す）。
 if(name.startsWith('..')||name.startsWith('data/candidate-answers/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){if(name.startsWith('data/')&&!name.startsWith('data/candidate-answers/'))lost.add(name);r.writeHead(404);return r.end();}
 r.writeHead(200,{'content-type':TYPES[path.extname(name)]||'application/octet-stream','cache-control':'max-age=3600'});fs.createReadStream(file).pipe(r);
});
// 画面の中の通信: ログインの確認は合成の応答、天気は読まない、地図はこの道具の保存を通す。
function pageSetup(page){
 const tools=['records','tower','diamond','pearl','skymap','multiscene'],own=location.origin,real=window.fetch.bind(window);
 sessionStorage.setItem('sorami.token',JSON.stringify({token:'synthetic',loginId:'prepared',tools}));
 window.fetch=(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url||String(input),location.href);
  if(url.origin===own)return real(input,options);
  if(/open-meteo/.test(url.host))return Promise.reject(TypeError('blocked'));
  if(/workers\.dev$|^localhost/.test(url.hostname))return Promise.resolve(new Response(JSON.stringify({allowed:true,tool:'skymap',loginId:'prepared',tools,favorites:[],records:[],sightings:[],rev:1}),{status:200,headers:{'content-type':'application/json'}}));
  // 画面は地図を数秒待って来なければ「標高不明」として先へ進む。待ち切れなかった数を残し、その日の答えを採らない（2026-12-28、0件と書いた日に3件あった）。
  // 要らなくなった先読みの取り消し（数ミリ秒）は数えない。画面の待ち時間は最短で7秒。
  let waiting=true;const asked=performance.now();options.signal?.addEventListener('abort',()=>{if(waiting&&performance.now()-asked>3000)window.__givenUp=(window.__givenUp||0)+1;},{once:true});
  return real('/__tile?p='+page+'&u='+encodeURIComponent(url.href),{headers:options.headers,signal:options.signal})
   .then(async r=>{const body=await r.arrayBuffer();return new Response(body,{status:r.status,headers:r.headers});}).finally(()=>{waiting=false;});
 };
}
let pages=0;
async function search(browser,base,set,date){
 const cut=set.lastIndexOf('-'),target=set.slice(0,cut),body=set.slice(cut+1),id=String(++pages);
 const context=await browser.newContext({viewport:{width:390,height:844},locale:'ja-JP',timezoneId:'Asia/Tokyo'});
 try{
  await context.addInitScript(pageSetup,id);const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(60000);
  await p.goto(base+'index.html#/explore');await p.waitForFunction(()=>typeof SkyMapUI==='object'&&typeof AstroNotesCandidatePicker==='object');
  await p.evaluate(async()=>{await startupSessionReady;});
  await p.evaluate(([t,b,d])=>{SkyMapUI.setTarget(t);const s=document.getElementById('skyMapBody');s.value=b;s.dispatchEvent(new Event('change',{bubbles:true}));SkyMapUI.setTime(Date.parse(d+'T12:00:00+09:00'));},[target,body,date]);
  await p.waitForTimeout(800);
  await p.evaluate(()=>document.dispatchEvent(new CustomEvent('astronotes-explore-open-sheet',{detail:{search:true}})));
  const state=s=>p.waitForFunction(s=>{const b=document.getElementById('candidateSearchAction');return b?.dataset.state===s&&b.hasAttribute('data-candidate-started');},s,{timeout:900000});
  await state('searching');await state('idle');
  // 画面が握って続けた異常（データを読めないなど）も、答えが欠けた印として扱う。
  const noted=(await p.evaluate(()=>JSON.parse(localStorage.getItem('astronotes.trial.errors')||'[]'))).filter(e=>e.source!=='candidates.prepared');
  const givenUp=await p.evaluate(()=>window.__givenUp||0);
  const saved=await p.evaluate(()=>AstroNotesCandidatePicker.exportSearch()),r=saved?.result,wanted=saved&&P.conditions(saved.key);
  const why=!r?'答えがない':errors.length?'画面のエラー '+errors[0]:noted.length?'画面の記録 '+noted[0].source+' '+noted[0].message:lost.size?'配信データがない '+[...lost][0]:failures.get(id)?'地図を'+failures.get(id)+'件読めない':givenUp?'地図を'+givenUp+'件待ち切れない':wanted?.date!==date||wanted.targetId!==target||wanted.body!==body?'条件が違う'
   :r.stalled||r.coverage.retryPending||r.coverage.timeDeferredPoints||r.canContinue&&r.pauseReason!=='enough-places'?'確かめきれない地点がある'
   :!r.counts.mapRegions&&!r.counts.mapPoints&&r.counts.checked>0?'見える場所の地図を使えていない':'';
  const packed=why?null:P.pack(saved,today);
  return packed&&!P.unpack(packed,saved.key)?{why:'別の日の候補が混じる'}:why?{why}:{key:wanted.key,packed};
 }finally{failures.delete(id);await context.close();}
}
(async()=>{
 const {searchRules}=await import(W+'tools/build-index.mjs'),rules=searchRules();
 if(!fs.readFileSync(W+'astronotes-candidate-search.js','utf8').includes('rules:"'+rules+'"'))throw Error('配信物が古い。先に ./bump.sh');
 fs.mkdirSync(OUT,{recursive:true});
 const empty={format:P.FORMAT,rules,sets:{}};let index=fs.existsSync(OUT+'index.json')?JSON.parse(fs.readFileSync(OUT+'index.json','utf8')):empty;
 const DAYFILE=/^\d{4}-\d\d-\d\d\.json\.gz$/,intact=(set,date)=>{try{return sha(fs.readFileSync(fileOf(set,date))).startsWith(index.sets[set].days[date]);}catch{return false;}};
 const same=index.format===P.FORMAT&&index.rules===rules,fileOf=(set,date)=>OUT+set+'/'+date+'.json.gz';
 const write=()=>{index.sets=Object.fromEntries(Object.entries(index.sets).sort().map(([n,s])=>[n,{key:s.key,days:Object.fromEntries(Object.entries(s.days).sort())}]));
  fs.writeFileSync(OUT+'index.json.tmp',JSON.stringify(index)+'\n');fs.renameSync(OUT+'index.json.tmp',OUT+'index.json');};
 let work=[];const old=(set,date)=>JSON.parse(zlib.gunzipSync(fs.readFileSync(fileOf(set,date))));
 if(verify){
  const made=Object.entries(index.sets).flatMap(([set,s])=>Object.keys(s.days).map(date=>[set,date]));if(!made.length)throw Error('作ってある日がない');
  if(!made.every(([set,date])=>intact(set,date)))throw Error('壊れている日がある');
  const n=Math.min(verify,made.length);work=Array.from({length:n},(_,i)=>made[Math.floor((i+.5)*made.length/n)]);
 }else{
  if(!same)index=empty;
  for(const s of Object.keys(index.sets))for(const date of Object.keys(index.sets[s].days))if(sets.includes(s)&&!dates.includes(date))delete index.sets[s].days[date];
  for(const date of dates)for(const set of sets)if(!index.sets[set]?.days[date]||!intact(set,date))work.push([set,date]);
 }
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
 const total=work.length,started=Date.now(),skipped=[],different=[];let done=0;
 await Promise.all(Array.from({length:Math.min(jobs,total)},async()=>{
  // 長く使い続けると重くなるので、30日ごとに開き直す。
  let browser=null,used=0;
  while(work.length){
   const [set,date]=work.shift();if(!browser||used++>=30){await browser?.close();browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true});used=1;}
   let answer=null;const began=Date.now();
   for(let attempt=0;attempt<4&&!answer?.packed;attempt++)answer=await search(browser,base,set,date).catch(e=>({why:e.message.split('\n')[0]}));
   done++;const took=Math.round((Date.now()-began)/1000)+'秒';
   if(!answer.packed){skipped.push(set+' '+date+' '+answer.why);console.log(done+'/'+total,set,date,took,'書かない:',answer.why);continue;}
   if(verify){
    // 所要時間と、調べた格子の数（読み込みの順で1〜3動く。画面には出ない）は比べない。
    const plain=({result:{elapsedMs:_ms,...rest}})=>JSON.stringify(rest,(k,v)=>/^(terrain|building|tree)Cells$/.test(k)?undefined:v);
    const equal=index.sets[set].key===answer.key&&plain(old(set,date))===plain(answer.packed);
    if(!equal)different.push(set+' '+date);console.log(done+'/'+total,set,date,took,equal?'同じ':'違う');continue;
   }
   const bytes=zlib.gzipSync(JSON.stringify(answer.packed),{level:9}),own=index.sets[set]||={key:answer.key,days:{}};
   if(own.key!==answer.key){skipped.push(set+' '+date+' 条件の形が違う');continue;}
   fs.mkdirSync(OUT+set,{recursive:true});fs.writeFileSync(fileOf(set,date),bytes);own.days[date]=sha(bytes).slice(0,16);write();
   console.log(done+'/'+total,set,date,took,answer.packed.result.rows.length+'行',Math.round(bytes.length/1024)+'KB','取り寄せ'+fetched,'保存'+hits);
  }
  await browser?.close();
 }));
 server.close();
 if(verify){
  if(different.length||skipped.length)throw Error('版を書き換えない: '+[...different,...skipped].join(' / '));
  index.rules=rules;write();
 }else{
  write();
  for(const set of sets)if(fs.existsSync(OUT+set))for(const f of fs.readdirSync(OUT+set))if(DAYFILE.test(f)&&!index.sets[set]?.days[f.slice(0,10)])fs.rmSync(OUT+set+'/'+f);
 }
 console.log('終わり',Math.round((Date.now()-started)/60000)+'分',Object.entries(index.sets).map(([n,s])=>n+' '+Object.keys(s.days).length+'日').join(' '),'書かなかった日',skipped.length);
 for(const s of skipped)console.log(' ',s);
})().catch(e=>{console.error(e.message);process.exit(1);});
