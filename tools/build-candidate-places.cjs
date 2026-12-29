// 「候補を探す」の場所カードを作り、data/candidate-places/ に書く（2026-12-28）。使う側は src/features/candidates/place-cards.js。
// 対象が見える立ち位置を1回だけ全部数え、そこから対象のまわりで何度から上なら空が見えるかを測る。日付ごとの答えは作らない。
// 配るのと同じ画面を Chrome で開き、画面の検索が使う判定をそのまま呼ぶ。先に ./bump.sh を済ませておく。
// 地図は CACHE_DIR に残して使い回し、途中の結果も同じ版の間はそこに残す（止まっても同じコマンドで続きから）。
// 使い方: node tools/build-candidate-places.cjs [--targets skytree,tokyotower] [--jobs 6] [--verify 240]
//   最後に、確かと答えた候補を --verify 件ずつ抜き取り、画面の検索の判定で確かめる。1件でも違えば書かない。
//   反対に、出ないと答えた日も --zeros 件（標準40）選び、今の検索が候補を出さないことを確かめる。
//   --from 2026-12-28  数え始める日。途中で日付が変わっても、同じ日を渡せば続きから使える。
//   --days 366  場所カードの代わりに、画面の検索を1日ずつ走らせた答えを配る（立つ場所が日ごとに動く富士山用。期限の先は画面がその場で探す）。
//     同じ版で日を延ばす時は、配っている日の答えをそのまま使い、足りない日だけ探す。
//   --pick 3,40  --days の中のこの番号の答えだけを探して途中の結果に残し、配るファイルは書かない（何台かで手分けする時）。番号は 日*2（太陽）・日*2+1（月）。
//   --settle 5  確かと言えない場所だけがある日を、これから5年分、画面の検索と同じ判定で先に確かめておく。
//   --verify-only  作ってあるカードを確かめ直し、全部正しければ版だけ書き換える（答えが変わるはずのない整理の後に使う）。
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {chromium}=require('playwright'),W=path.resolve(__dirname,'..')+'/',OUT=W+'data/candidate-places/';
require(W+'astronotes-core.js');const Cards=require(W+'src/features/candidates/place-cards.js'),{conditions}=require(W+'src/features/candidates/prepared-answers.js'),{Jst}=globalThis.AstroNotes;
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1];};
const targets=arg('targets','skytree,tokyotower').split(','),jobs=Number(arg('jobs',6)),verify=Number(arg('verify',240)),zeros=Number(arg('zeros',40)),settle=Number(arg('settle',5)),dayChecks=Number(arg('day-checks',6)),dayCount=arg('days',null)===null?0:Number(arg('days')),pick=arg('pick',null)?.split(',').map(Number),only=process.argv.includes('--verify-only'),countOnly=process.argv.includes('--count-only'),BODIES=['sun','moon'];
{const day=arg('from',null);if(day!==null&&(!/^\d{4}-\d\d-\d\d$/.test(day||'')||!Number.isFinite(Date.parse(day+'T00:00:00+09:00'))||Jst.date(Date.parse(day+'T00:00:00+09:00'))!==day))throw Error('--from は 2026-12-28 の形で: '+day);}
for(const [name,n] of Object.entries({jobs,verify,zeros,settle,dayChecks,...(dayCount===0?{}:{days:dayCount})}))if(!Number.isSafeInteger(n)||n<1)throw Error('--'+name+' は1以上の整数で渡す');
if(pick&&(!dayCount||pick.some(i=>!Number.isSafeInteger(i)||i<0||i>=dayCount*2)))throw Error('--pick は --days の中の番号で渡す');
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
const lost=new Set();
// 画面の検索が使う部品を、この道具で開いた画面でだけ window.__places に出す。製品のファイルは変えない。
function expose(js){
 const put=(text,before,add)=>{if(text.split(before).length!==2)throw Error('検索の部品の置き場所が変わった: '+before);return text.replace(before,()=>add+'\n'+before);};
 js=put(js,' return {evaluate,visibility:(plan,solution,options={})=>','(globalThis.__places||={}).model={evaluate,visibility,terrainRay,buildingRay,upperQuality};');
 return put(js,'const engine=AstroNotesCandidateDiscovery.createGenericSearch(','Object.assign(globalThis.__places||={},{loadModel,adviceOnce,acceptCandidate,provider,prefilter,planKey:()=>key(snapshot()),result:()=>engine.cached(snapshot()),reset(){live.resetBudget();treeGround.resetBudget();footprintGround.resetBudget();}});');
}
const server=http.createServer(async(q,r)=>{
 const u=new URL(q.url,'http://localhost');
 if(u.pathname==='/__tile'){
  const page=u.searchParams.get('p');
  try{const t=await tile(u.searchParams.get('u'),q.headers.range||'');r.writeHead(t.status,{'content-type':'application/octet-stream'});return r.end(t.body);}
  catch{failures.set(page,(failures.get(page)||0)+1);r.writeHead(502);return r.end();}
 }
 const name=path.normalize(decodeURIComponent(u.pathname)).replace(/^\/+/,'')||'index.html',file=W+name;
 if(name.startsWith('..')||name.startsWith('data/candidate-places/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){if(name.startsWith('data/')&&!name.startsWith('data/candidate-places/'))lost.add(name);r.writeHead(404);return r.end();}
 r.writeHead(200,{'content-type':TYPES[path.extname(name)]||'application/octet-stream','cache-control':'max-age=3600'});
 if(name==='astronotes-candidate-search.js')r.end(expose(fs.readFileSync(file,'utf8')));else fs.createReadStream(file).pipe(r);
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
// ---- ここからは画面の中で動く（shareShapes だけは道具の中） ----
// 1. 見える立ち位置の数え上げ。区画をまとめて捨てる近道（visibility-map.js regionHidden）は見落としがあるので使わない。
async function findPlaces([targetId,part,parts,from]){
 const P=globalThis.__places,A=AstroNotesAlign,B=AstroNotesBodies,G=AstroNotesTerrain,D=Math.PI/180,DAY=86400000,target=A.targetById(targetId),model=await P.loadModel()&&P.model;
 const minKm=AstroNotesCandidateRecommend.farMinM(target,false)/1000,maxKm=50,top=Math.max(...target.parts.map(p=>p.m)),kinds=new Set(['viewpoint','plaza','park','riverbank']);
 const declination=(lat,az,alt)=>Math.asin(Math.sin(lat*D)*Math.sin(alt*D)+Math.cos(lat*D)*Math.cos(alt*D)*Math.cos(az*D))/D;
 const planAt=(body,at)=>({target,partId:'__whole',limb:'center',matchMode:'near',body,at,timeWindow:{kind:'none'},timeSpec:{kind:'day',at,timezone:'Asia/Tokyo'},lens:{mode:'unspecified'},extraTargets:[],requestKey:''}),plan=planAt('sun',from);
 // その場所で重なる赤緯は決まっているので、赤緯の近い日だけを試す。月の振れ幅が変わる年も含め、太陽と月の1年分。
 const middle={latitude:target.latitude,longitude:target.longitude,elevation:10},days=[];
 for(let i=0;i<365;i++)for(const body of ['sun','moon']){const at=from+i*DAY,s=B.state(body,at+DAY/2,middle);days.push({at,body,d:declination(target.latitude,s.azimuth,s.geometricAltitude??s.apparentAltitude)});}
 const out={places:[],tried:0,points:0},found=new Map(),seen=new Set();
 async function test(point,data){
  const line=G.inverse(point.latitude,point.longitude,target.latitude,target.longitude);if(line.km<minKm||line.km>maxKm)return;
  const wanted=declination(point.latitude,line.azimuth,Math.atan2(top-(point.groundM||0),line.km*1000)/D-.3);if(Math.abs(wanted)>29.6)return;
  out.tried++;let tested,fits=false;
  for(const day of days.slice().sort((a,b)=>Math.abs(a.d-wanted)-Math.abs(b.d-wanted)).filter((_,i)=>i<6||i%3===0).slice(0,16)){
   P.reset();tested=await model.evaluate(planAt(day.body,day.at),point,data,{isCurrent:()=>true});
   if(tested.recommend)break;if(tested.status==='no-overlap')continue;
   // 日付によらない理由（塔への線・塔の上部・立つ高さ）で落ちた場所だけを捨てる。その日の天体が隠れただけの場所は残す。
   if(tested.reason!=='geometric-opportunities'||tested.upperQuality)break;fits=true;
  }
  if(!tested.recommend&&(!fits||tested.upperQuality))return;
  const {additionalCandidates:_a,visibility:_v,requestKey:_k,...row}=tested,o=tested.assumedObserver||{...point,elevation:point.surfaceElevationM??point.groundM,eyeM:point.eyeM??1.5};
  if(G.inverse(o.latitude,o.longitude,target.latitude,target.longitude).km<minKm)return;
  const id=[o.latitude,o.longitude,o.elevation].join();if(!found.has(id)||tested.recommend&&!found.get(id).row)found.set(id,{observer:o,surveyed:!!point.surveyedTargets?.includes(targetId),row:tested.recommend?row:null});
 }
 // 調査済みの展望台などは、見えることを調べてあるので全部測る。今の検索で候補になるかは、後の確認（confirm）が決める。
 if(part===null){await P.adviceOnce();for(const p of await P.provider.surveyed(plan)){
  // 今の検索が候補にしない種類と、塔の上部を確かめられない場所は測らない。
  const o={...p,elevation:p.groundM};if(!kinds.has(p.placeKind))continue;P.reset();if(!['model-clear','not-applicable'].includes((await model.upperQuality(o,target,{isCurrent:()=>true})).status))continue;
  if(G.inverse(p.latitude,p.longitude,target.latitude,target.longitude).km>=minKm)out.places.push({observer:o,surveyed:true,row:null});}return out;}
 const dy=.02,dx=dy/Math.cos(target.latitude*D),cells=[];
 for(let y=-24;y<=24;y++)for(let x=-24;x<=24;x++){
  const la=target.latitude+y*dy,lo=target.longitude+x*dx,line=G.inverse(la,lo,target.latitude,target.longitude);if(line.km<minKm-1.6||line.km>maxKm+1.6)continue;
  if(Math.abs(declination(la,line.azimuth,0))<=31+Math.atan2(1.6,line.km)/D)cells.push([lo-dx/2,la-dy/2,lo+dx/2,la+dy/2]);
 }
 out.cells=cells.length;
 for(const bbox of cells.filter((_,i)=>i%parts===part)){
  const map=await P.prefilter.regions(plan,[{id:'c',bbox}],{isCurrent:()=>true});
  for(let cursor=0,pages=0;cursor!==null&&cursor!==undefined;pages++){
   if(pages>200)throw Error('地点の読み込みが終わらない');
   const data=await P.provider.load(plan,{regions:[{id:'c',bbox}],cursor,pointKinds:kinds,maxTiles:12,maxPoints:480});if(data.coverage.failedRegions?.length)throw Error('地点を読めない');
   for(const p of data.points){
    const id=[p.surfaceId||p.sourceId,p.latitude.toFixed(7),p.longitude.toFixed(7)].join();
    if(seen.has(id)||!kinds.has(p.placeKind)||p.latitude<bbox[1]||p.latitude>=bbox[3]||p.longitude<bbox[0]||p.longitude>=bbox[2])continue;
    seen.add(id);out.points++;if(!map||P.prefilter.point(plan,p,map.context))await test(p,data);
   }
   cursor=data.coverage.nextCursor;
  }
 }
 out.places=[...found.values()];return out;
}
// 2. 1か所ずつ、対象のまわりの空の下端を測る。
async function measureSky([targetId,list]){
 const P=globalThis.__places,A=AstroNotesAlign,D=Math.PI/180,target=A.targetById(targetId),model=await P.loadModel()&&P.model,k=AstroNotesAtmosphere.targetK(),STEP=.05,FINE=.01,LOW=-.6,out=[],options={isCurrent:()=>true};
 // 対象の端までの角度。都庁は中心から片側89mまである。
 const wide=(o,g)=>{const u=A.towerOutline(o,target,{eyeM:o.eyeM,ringsOnly:true}),project=A.viewProjector(g.azimuth,g.angle);let far=0;for(const r of (u.hitPolygons||u.polygons||[u.hitPoints||u.points]).filter(Boolean))for(const q of r){const v=project(q[0],q[1]);if(v)far=Math.max(far,Math.abs(v[0]));}return far;};
 for(const {observer:o,surveyed} of list){
  const g=A.geometryFrom(o,target,{eyeM:o.eyeM}),eye=o.elevation+o.eyeM,high=g.angle+1.3,half=Math.ceil((Math.max(Math.atan2(45,g.distanceKm*1000)/D,wide(o,g))+.95)/STEP),sky=[];
  const ray=(azimuth,altitude)=>({azimuth:(azimuth+360)%360,altitude,maxM:Math.max(g.distanceKm*1000,AstroNotesCandidateModel.skyRange(eye,altitude,k)),refractionK:k,targetKey:targetId});
  const ground=async(az,alt)=>{const r=await model.terrainRay(o,ray(az,alt),options);return r.hit?'blocked':r.status==='model-clear'?'clear':'unknown';};
  const built=async(az,alt)=>{const r=await model.buildingRay(o,ray(az,alt),options);return r.status==='model-clear'?'clear':r.status;};
  // ある高さで空なら、それより上も空。隣の方位の値の近くから始めて、下端を 0.01° まで挟む。戻り値は下端か、'blocked'・'unknown'。
  async function edge(look,azimuth,from,guess){
   let low=from,up=null;const near=Math.max(from,Math.min(high,guess+.02));
   if(await look(azimuth,near)==='clear'){up=near;const under=near-.04;if(under>from&&await look(azimuth,under)!=='clear')low=under;}else low=near;
   if(up===null){const top=await look(azimuth,high);if(top!=='clear')return top;up=high;}
   while(up-low>FINE){const m=(low+up)/2;if(await look(azimuth,m)==='clear')up=m;else low=m;}
   return up;
  }
  let before=0,hill=0;
  for(let i=-half;i<=half;i++){
   P.reset();const azimuth=g.azimuth+i*STEP;
   // 地形は1本ごとに50km先までたどるので重い。建物と木の下端を先に決め、そこで地形を1回だけ確かめる。
   let up=surveyed?LOW:await edge(built,azimuth,LOW,before);
   if(typeof up==='number'){before=up;if(surveyed||await ground(azimuth,up)!=='clear'){up=await edge(ground,azimuth,up,Math.max(up,hill));if(typeof up==='number')hill=up;}}
   sky.push(typeof up==='number'?Math.ceil(up*1000):up==='blocked'?99000:null);
  }
  out.push({sky,step:STEP,azimuth:g.azimuth,angle:g.angle,distanceM:g.distanceKm*1000});
 }
 return out;
}
// 3. カードの答えを、画面の検索と同じ判定（塔の上部、天体の見え方）で確かめる。
async function confirm([targetId,list]){
 const P=globalThis.__places,A=AstroNotesAlign,DAY=86400000,target=A.targetById(targetId),model=await P.loadModel()&&P.model,out=[];await P.adviceOnce();
 for(const {observer:o,body,at,whole} of list){
  P.reset();const day=AstroNotesCandidateDiscovery.day(at),plan={target,partId:'__whole',limb:'center',matchMode:'near',body,at:day,timeWindow:{kind:'none'},timeSpec:whole?{kind:'window',start:at-600000,end:at+600000}:{kind:'instant',at},lens:{mode:'unspecified'},extraTargets:[],requestKey:''};
  if(whole){
   const {additionalCandidates:_a,visibility:_v,requestKey:_k,...row}=await model.evaluate({...plan,timeSpec:{kind:'instant',at}},o,{features:[]},{isCurrent:()=>true});out.push(row.recommend?row:null);continue;
  }
  const options={isCurrent:()=>true},upper=await model.upperQuality(o,target,options),geometry=A.geometryFrom(o,target,{eyeM:o.eyeM}),seen=await model.visibility(plan,{observer:o,event:{at},geometry,anchor:target},options);
  out.push({ok:seen.status==='model-clear'&&['model-clear','not-applicable'].includes(upper.status),status:seen.status,upper:upper.status});
 }
 return out;
}
// 2の続き. 測った方位の間（0.0125°おき）を、両隣の高い方で1本ずつ確かめる。0.05°は18km先で約16mになり、細い建物や高さ不明の建物が隙間に入る。
// 空でない所は、その方位の下端を測って両隣を高い側へ直す（確かめられなければ両隣も不明）。地形はなめらかなので見ない。
async function fillGaps([targetId,list]){
 const P=globalThis.__places,A=AstroNotesAlign,target=A.targetById(targetId),model=await P.loadModel()&&P.model,k=AstroNotesAtmosphere.targetK(),FINE=.01,PARTS=4,out=[],options={isCurrent:()=>true};
 for(const {observer:o,surveyed,sky:was,azimuth:center,angle,distanceM,step} of list){
  const sky=was.slice(),half=(was.length-1)/2,eye=o.elevation+o.eyeM,high=angle+1.3;let raised=0;
  const look=async(az,altitude)=>{const v=await model.buildingRay(o,{azimuth:(az+360)%360,altitude,maxM:Math.max(distanceM,AstroNotesCandidateModel.skyRange(eye,altitude,k)),refractionK:k,targetKey:targetId},options);return v.status==='model-clear'?'clear':v.status;};
  if(!surveyed)for(let i=0;i<was.length-1;i++){
   const a=was[i],b=was[i+1];if(a===null||b===null||a>=99000||b>=99000)continue;
   P.reset();
   for(let j=1;j<PARTS;j++){
    const az=center+(i-half+j/PARTS)*step;let low=Math.max(a,b)/1000,up=high;if(await look(az,low)==='clear')continue;
    const top=await look(az,high);let edge;
    if(top!=='clear')edge=top==='blocked'?99000:null;else{while(up-low>FINE){const m=(low+up)/2;if(await look(az,m)==='clear')up=m;else low=m;}edge=Math.ceil(up*1000);}
    raised++;for(const n of [i,i+1])sky[n]=edge===null||sky[n]===null?null:Math.max(sky[n],edge);
   }
  }
  out.push({sky,raised});
 }
 return out;
}
// 対象の形: 基準点（対象の先端として使う高さ）から下へ測った高さごとの左右の幅。間の空いた形（都庁の2つの塔）は、同じ高さに複数の幅を持つ。
// 建物の立体データを読み終えてから測る（待たないと±25mの仮の箱になる）。輪郭の上端は基準点と違うことがある（都庁は17m上）。
async function shapesOf([targetId,observers]){
 const P=globalThis.__places,A=AstroNotesAlign,D=Math.PI/180,target=A.targetById(targetId);await P.loadModel();
 return observers.map(observer=>{
  const g=A.geometryFrom(observer,target,{eyeM:observer.eyeM}),project=A.viewProjector(g.azimuth,g.angle),o=A.towerOutline(observer,target,{eyeM:observer.eyeM,ringsOnly:true}),metres=v=>v*D*g.distanceKm*1000;
  const rings=(o.hitPolygons||o.polygons||[o.hitPoints||o.points]).filter(Boolean).map(r=>r.map(q=>project(q[0],q[1])).filter(Boolean).map(([x,y])=>[metres(x),-metres(y)])).filter(r=>r.length>=3);
  let from=Infinity,to=-Infinity;for(const r of rings)for(const [,h] of r){from=Math.min(from,h);to=Math.max(to,h);}
  const slice=Math.max(.02,Number(((to-from)/375).toPrecision(2))),slices=new Map();
  for(const ring of rings){const own=new Map();ring.forEach((a,i)=>{const b=ring[(i+1)%ring.length],lo=Math.min(a[1],b[1]),hi=Math.max(a[1],b[1]);
   for(let n=Math.floor(lo/slice);n<=Math.floor(hi/slice);n++){const p=Math.max(lo,n*slice),q=Math.min(hi,(n+1)*slice),x=h=>a[0]+(b[0]-a[0])*(h-a[1])/(b[1]-a[1]),xs=hi-lo<1e-9?[a[0],b[0]]:[x(p),x(q)],row=own.get(n)||[Infinity,-Infinity,Infinity,-Infinity];
    own.set(n,[Math.min(row[0],p),Math.max(row[1],q),Math.min(row[2],...xs),Math.max(row[3],...xs)]);}});
   for(const [n,span] of own){if(!slices.has(n))slices.set(n,[]);slices.get(n).push(span);}}
  // near: その場所からの見かけで 0.015°。
  return {slice,near:g.distanceKm*1000*Math.tan(.015*D),slices:[...slices].sort((a,b)=>a[0]-b[0]).map(([n,spans])=>[n,mergeSpans(spans,slice/50,slice/50)])};
 });
}
// 左右に重なるか、間が gap 以下の幅を1つにする。上下の端が tolerance より違う幅はまとめない（まとめると、無い所まで形で埋まる）。
function mergeSpans(spans,gap,tolerance){
 const out=[];
 for(const s of [...spans].sort((a,b)=>a[2]-b[2])){
  const w=out.find(w=>s[2]<=w[3]+gap&&Math.abs(s[0]-w[0])<=tolerance&&Math.abs(s[1]-w[1])<=tolerance);
  if(w){w[0]=Math.min(w[0],s[0]);w[1]=Math.max(w[1],s[1]);w[3]=Math.max(w[3],s[3]);}else out.push([...s]);
 }
 return out.filter((s,i)=>!out.some((w,k)=>k!==i&&w[0]<=s[0]&&w[1]>=s[1]&&w[2]<=s[2]&&w[3]>=s[3]&&(k<i||w.some((v,n)=>v!==s[n]))));
}
// 向きで形が変わるので場所ごとに測り、配る形が、その場所からの見かけで 0.015° 以内に合えば使い回す。細かい差まで見える近い場所から決める。
// 比べるのは配る形そのもの。はみ出しも欠けも 0.015° までなので、使う側（place-cards.js SHAPE_DEG）は輪郭のすぐそばを確かとしない。
function shareShapes(shapes){
 const kept=[],of=[],round=v=>Math.round(v*100)/100;
 // a の各幅が、near だけ広げた b の幅で隙間なく覆えるか。使うのは、上下の端が a の幅を覆うものだけ。
 const within=(a,b,near)=>a.every(s=>{let x=s[2]-1e-9;for(const w of b.filter(w=>w[0]-near<=s[0]&&w[1]+near>=s[1]).sort((p,q)=>p[2]-q[2])){if(w[2]-near>x)break;x=Math.max(x,w[3]+near);}return x>=s[3];});
 const fits=(a,b)=>a.slice===b.slice&&a.stored.length===b.slices.length&&b.slices.every(([n,spans],i)=>a.stored[i][0]===n&&within(spans,a.stored[i][1],b.near)&&within(a.stored[i][1],spans,b.near));
 for(const i of shapes.map((_,i)=>i).sort((a,b)=>shapes[a].near-shapes[b].near)){
  const shape=shapes[i];let at=kept.findIndex(a=>fits(a,shape));
  if(at<0)at=kept.push({slice:shape.slice,near:shape.near,stored:shape.slices.map(([n,spans])=>[n,mergeSpans(spans,shape.near,shape.near/4).map(row=>row.map(round))])})-1;
  of[i]=at;
 }
 // 上下に続く、左右がほぼ同じ段は1つにする（見かけで 0.002° まで）。
 const stack=(stored,near)=>{const out=[];for(const s of stored.flatMap(([,spans])=>spans)){const w=out.findLast(w=>Math.abs(w[1]-s[0])<=.011&&Math.abs(w[2]-s[2])<=near/8&&Math.abs(w[3]-s[3])<=near/8);if(w)w[1]=s[1];else out.push([...s]);}return out;};
 return {profiles:kept.map(k=>stack(k.stored,k.near)),of};
}
// 4. カードが確かと答える時刻。地平線の近くの高さは大気の計算で0.1°変わるので、道具（Node）ではなく必ず画面の計算で求める。
function certainTimes([targetId,profiles,places,first,days,limit]){
 const C=AstroNotesPlaceCards,A=AstroNotesAlign,B=AstroNotesBodies,target=A.targetById(targetId),tracks=new Map(),DAY=86400000;
 const trackOf=(body,start)=>{const k=body+start;if(!tracks.has(k))tracks.set(k,C.track(B,body,target,start));return tracks.get(k);};
 return places.map(place=>{const card=C.open({...place,row:{assumedObserver:place.observer}},profiles[place.shape],A),out=[];
  for(let i=0;i<days&&out.length<limit;i++)for(const body of ['sun','moon']){const start=first+i*DAY;for(const q of C.passes(card,{bodies:B,align:A,body,start,points:trackOf(body,start)}))if(q.certain)out.push({observer:place.observer,body,at:q.at});}
  return out;});
}
// 5. 配るカードの答えから、これから2年の太陽と月を交互に、等間隔に1件ずつ選ぶ。
function sampleAnswers([file,first,count]){
 const cards=AstroNotesPlaceCards.create(file,{bodies:AstroNotesBodies,align:AstroNotesAlign,photographability:AstroNotesCandidateModel.photographability}),out=[],DAYS=730;
 for(let i=0;i<count;i++){const n=Math.floor(i*DAYS/count),body=i%2?'moon':'sun',r=cards.answer({body,start:first+n*86400000});if(r?.rows.length){const row=r.rows[(i*7919)%r.rows.length];out.push({observer:row.assumedObserver,body,at:row.event.at,name:row.place.name});}}
 return out;
}
// カードが「隠れる」とした日と、重なる日の隣で「重ならない」とした日を、等間隔に選ぶ。
function sampleZeros([file,first,count]){
 const C=AstroNotesPlaceCards,A=AstroNotesAlign,B=AstroNotesBodies,cards=C.create(file,{bodies:B,align:A,photographability:AstroNotesCandidateModel.photographability}).cards,DAYS=180,pool={hidden:[],none:[]},rest=[];
 for(const body of ['sun','moon']){
  const starts=Array.from({length:DAYS},(_,d)=>first+d*86400000),tracks=starts.map(start=>C.track(B,body,file.target,start));
  for(const card of cards){if(card.place.borderline)continue;
   const kinds=starts.map((start,d)=>{const found=C.passes(card,{bodies:B,align:A,body,start,points:tracks[d]});return found.length?'seen':found.hidden?'hidden':'none';});
   kinds.forEach((kind,d)=>{if(kind==='hidden'||kind==='none'&&[kinds[d-1],kinds[d+1]].some(k=>k&&k!=='none'))pool[kind].push({observer:card.place.row.assumedObserver,body,at:starts[d],kind});
    else if(kind==='none')rest.push({observer:card.place.row.assumedObserver,body,at:starts[d],kind});});
  }
 }
 // 足りない分は、ほかの重ならない日で補う。
 const spread=(list,n)=>{const m=Math.min(list.length,n);return Array.from({length:m},(_,i)=>list[Math.floor((i+.5)*list.length/m)]);},out=[...spread(pool.hidden,Math.ceil(count/2)),...spread(pool.none,Math.floor(count/2))];
 return [...out,...spread(rest,count-out.length)];
}
// その日1日を今の検索で解いて、候補が出るか。
async function searchDays([targetId,list]){
 const P=globalThis.__places,target=AstroNotesAlign.targetById(targetId),model=await P.loadModel()&&P.model,out=[];await P.adviceOnce();
 for(const {observer,body,at} of list){P.reset();const row=await model.evaluate({target,partId:'__whole',limb:'center',matchMode:'near',body,at,timeWindow:{kind:'none'},timeSpec:{kind:'day',at,timezone:'Asia/Tokyo'},lens:{mode:'unspecified'},extraTargets:[],requestKey:''},observer,{features:[]},{isCurrent:()=>true});out.push(!!row.recommend);}
 return out;
}
// 6. 確かな候補が無く、確かと言えない場所だけがある日。施設は営業している時刻だけを数える。
async function doubtfulDays([file,body,from,to]){
 const P=globalThis.__places,out=[];await P.adviceOnce();
 const cards=AstroNotesPlaceCards.create({...file,settled:null},{bodies:AstroNotesBodies,align:AstroNotesAlign,photographability:AstroNotesCandidateModel.photographability}),accept=row=>P.acceptCandidate({},row);
 for(let day=from;day<to;day++)cards.answer({body,start:file.settled.first+day*86400000,accept,onDoubt:doubtful=>out.push({body,day,doubtful:doubtful.slice()})});
 return out;
}
// その場所のその日1日を、今の検索と同じ判定で解く。
async function settlePlaces([targetId,list]){
 const P=globalThis.__places,target=AstroNotesAlign.targetById(targetId),model=await P.loadModel()&&P.model,out=[];await P.adviceOnce();
 for(const {observer,body,at} of list){
  P.reset();const {additionalCandidates:more,visibility:_v,requestKey:_k,...row}=await model.evaluate({target,partId:'__whole',limb:'center',matchMode:'near',body,at,timeWindow:{kind:'none'},timeSpec:{kind:'day',at,timezone:'Asia/Tokyo'},lens:{mode:'unspecified'},extraTargets:[],requestKey:''},observer,{features:[]},{isCurrent:()=>true});
  const times=r=>[r.event.at,...(r.event.timeInterval||[r.event.at,r.event.at])].map(v=>Math.round((v-at)/1000));
  out.push({status:row.status,row:row.recommend?row:null,hits:row.recommend?[row,...(more||[])].filter(r=>r.event).map(times):[]});
 }
 return out;
}
// ---- 画面の中はここまで ----
// 測り方の版。測り方を変えて作り直さなければ test-candidate-prepared-answers.mjs が止める。
const MEASURED=sha(fs.readFileSync(__filename,'utf8').split('// ---- ')[1]).slice(0,16);
let pages=0;
async function openPage(browser,base){
 const id=String(++pages),context=await browser.newContext({viewport:{width:390,height:844},locale:'ja-JP',timezoneId:'Asia/Tokyo'});await context.addInitScript(pageSetup,id);
 const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(180000);
 await p.goto(base+'index.html#/explore');await p.waitForFunction(()=>typeof SkyMapUI==='object'&&typeof AstroNotesCandidatePicker==='object');await p.evaluate(async()=>{await startupSessionReady;});
 return {page:p,context,id,trouble:async()=>errors[0]||(lost.size?'配信データがない '+[...lost][0]:'')||(failures.get(id)?'地図を'+failures.get(id)+'件読めない':'')||(await p.evaluate(()=>window.__givenUp||0)?'地図を待ち切れない':'')};
}
// 分けた仕事を並列に進める。地図を読めなかった仕事は開き直してやり直し、4回だめなら残りを終えてから止める（終わった分は残るので、同じコマンドで続きから）。
// keep: 1つ終わるごとに残すファイル名の頭。止まっても終わった分はやり直さない。
async function spread(browser,base,work,run,keep='',chosen=null){
 const file=i=>keep+'-'+i+'.json',out=work.map((_,i)=>keep&&fs.existsSync(file(i))?JSON.parse(fs.readFileSync(file(i),'utf8')):undefined),queue=work.map((_,i)=>i).filter(i=>out[i]===undefined&&(!chosen||chosen.includes(i)));let done=work.length-queue.length;const given=[];
 await Promise.all(Array.from({length:Math.min(jobs,work.length)},async()=>{
  while(queue.length){
   const i=queue.shift();
   for(let attempt=0;;attempt++){
    let own=null,why='';try{own=await openPage(browser,base);out[i]=await run(own.page,work[i]);why=await own.trouble();}catch(e){why=e.message.split('\n')[0];}finally{if(own){failures.delete(own.id);await own.context.close();}}
    if(!why){if(keep){fs.writeFileSync(file(i)+'.tmp',JSON.stringify(out[i]));fs.renameSync(file(i)+'.tmp',file(i));}break;}if(attempt>=3){given.push((i+1)+'/'+work.length+' '+why);break;}console.log('  やり直す',i+1+'/'+work.length,why);
   }
   if(++done%Math.ceil(work.length/10)===0||done===work.length)console.log('  '+done+'/'+work.length,'取り寄せ'+fetched);
  }
 }));
 if(given.length)throw Error('終わらなかった仕事: '+given.join('、'));
 return out;
}
const chunks=(list,size)=>Array.from({length:Math.ceil(list.length/size)},(_,i)=>list.slice(i*size,(i+1)*size)),R3=v=>Math.round(v*1000)/1000;
function sharedParts(places){
 const surfaces=[],evidence=[],index=(list,value)=>{const text=JSON.stringify(value);let i=list.findIndex(x=>x.text===text);if(i<0)i=list.push({text,value})-1;return i;};
 const packed=places.map(({row,...place})=>{const {surfaceGeometry,sourceEvidence:_s,...observer}=row.assumedObserver,{sourceEvidence,event:_e,...rest}=row;return {...place,row:{...rest,assumedObserver:{...observer,surface:index(surfaces,surfaceGeometry??null),evidence:index(evidence,sourceEvidence??null)}}};});
 return {places:packed,surfaces:surfaces.map(x=>x.value),evidence:evidence.map(x=>x.value)};
}
// 画面で標準の条件のまま1日を探し、その答えを返す。情報を読めなかった日・確かめきれなかった日は why を返す。
async function searchDay(p,[target,body,date]){
 await p.evaluate(([t,b,d])=>{SkyMapUI.setTarget(t);const s=document.getElementById('skyMapBody');s.value=b;s.dispatchEvent(new Event('change',{bubbles:true}));SkyMapUI.setTime(Date.parse(d+'T12:00:00+09:00'));},[target,body,date]);await p.waitForTimeout(800);
 await p.evaluate(()=>document.dispatchEvent(new CustomEvent('astronotes-explore-open-sheet',{detail:{search:true}})));
 for(const state of ['searching','idle'])await p.waitForFunction(s=>{const b=document.getElementById('candidateSearchAction');return b?.dataset.state===s&&b.hasAttribute('data-candidate-started');},state,{timeout:2700000});
 // coverage.loaded（読んだ区画の一覧）は1日で数十MBあり、受け渡すと画面ごと落ちる。画面も保存の時に捨てているので、画面の中で外す。
 const {key,result:r,noted}=await p.evaluate(()=>{
  const got=globalThis.__places.result(),noted=JSON.parse(localStorage.getItem('astronotes.trial.errors')||'[]').filter(e=>e.source!=='candidates.prepared');
  return {key:globalThis.__places.planKey(),result:got?JSON.parse(JSON.stringify({...got,coverage:{...got.coverage,loaded:undefined}})):null,noted};
 });
 const wanted=conditions(key),start=Date.parse(date+'T00:00:00+09:00');
 const why=!r?'答えがない':noted.length?'画面の記録 '+noted[0].source+' '+noted[0].message:wanted?.start!==start||wanted.targetId!==target||wanted.body!==body?'条件が違う'
  :r.stalled||r.coverage.retryPending||r.coverage.timeDeferredPoints||r.canContinue&&r.pauseReason!=='enough-places'?'確かめきれない地点がある':!r.rows.every(q=>q.event?.at>=start&&q.event.at<start+86400000)?'別の日の候補が混じる':'';
 // visibility（見通しを確かめた光線の記録）は探した後に読む所が無いので配らない。
 const {requestKey:_k,cached:_c,elapsedMs:_ms,...rest}=r||{};
 return why?{why}:{key:wanted.key,start,body,result:{...rest,rows:r.rows.map(({requestKey:_q,visibility:_v,...row})=>row)}};
}
(async()=>{
 const {searchRules}=await import(W+'tools/build-index.mjs'),rules=searchRules();
 if(!fs.readFileSync(W+'astronotes-candidate-search.js','utf8').includes('rules:"'+rules+'"'))throw Error('配信物が古い。先に ./bump.sh');
 const today=arg('from',Jst.date(Date.now())),from=Date.parse(today+'T00:00:00+09:00'),work=cacheDir+'/places-'+rules+'/';fs.mkdirSync(work,{recursive:true});fs.mkdirSync(OUT,{recursive:true});
 // 途中の結果。版と対象が同じなら使い回す。
 const kept=async(name,make)=>{const file=work+name+'.json';if(fs.existsSync(file))return JSON.parse(fs.readFileSync(file,'utf8'));const value=await make();fs.writeFileSync(file+'.tmp',JSON.stringify(value));fs.renameSync(file+'.tmp',file);return value;};
 const named=value=>sha(JSON.stringify(value)).slice(0,12);
 const indexFile=OUT+'index.json',was=fs.existsSync(indexFile)?fs.readFileSync(indexFile,'utf8'):'',index=was?JSON.parse(was):{format:Cards.FORMAT,rules,targets:{}};
 // 書き出し。鍵は書き出し先ごとに1つ（途中の結果の置き場所が違っても同じ）。対象を分けて同時に作れるよう、鍵を取ってから索引を読み直す。
 const replace=(file,data)=>{const next=file+'.'+process.pid+'.tmp';fs.writeFileSync(next,data);fs.renameSync(next,file);};
 const locked=async work=>{
  const lock=path.join(os.tmpdir(),'astronotes-places-'+sha(OUT).slice(0,12)+'.lock');
  for(let i=0;;i++)try{fs.mkdirSync(lock);break;}catch(e){if(e.code!=='EEXIST'||i>=100)throw Error('索引の鍵を取れない: '+lock);await pause(200);}
  try{work();}finally{fs.rmdirSync(lock);}
 };
 // 1つの対象のカードと索引は続けて差し替える。後の対象で止まっても、書き終えた対象は食い違わない。
 const publishEntry=(id,entry,before=()=>{})=>locked(()=>{
  before();const now=fs.existsSync(indexFile)?JSON.parse(fs.readFileSync(indexFile,'utf8')):null,others=now?.rules===rules?now.targets:{};
  replace(indexFile,JSON.stringify({format:Cards.FORMAT,rules,targets:{...others,[id]:entry}})+'\n');
 });
 const publish=(id,bytes,entry)=>publishEntry(id,entry,()=>replace(OUT+id+'.json.gz',bytes));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true});
 try{
  for(const id of targets){
   const began=Date.now(),say=(...a)=>console.log(id,Math.round((Date.now()-began)/1000)+'秒',...a);
   // 配っている1日分の答え。索引と中身が合わなければ使わない。
   const own=index.targets[id],dayFile=(body,date)=>OUT+id+'/'+body+'-'+date+'.json.gz';
   const delivered=(body,date)=>{const hash=own?.days?.[body]?.[Math.round((Date.parse(date+'T00:00:00+09:00')-own.first)/86400000)],bytes=hash&&fs.existsSync(dayFile(body,date))?fs.readFileSync(dayFile(body,date)):null;return bytes&&sha(bytes).startsWith(hash)?{bytes,answer:JSON.parse(zlib.gunzipSync(bytes))}:null;};
   if(only&&own?.days){
    // 候補のある日と0件の日を、天体ごとに --day-checks 日ずつ選び、今の検索と条件も候補も違わないことを確かめる。
    const all=BODIES.flatMap(body=>own.days[body].flatMap((hash,n)=>{if(!hash)return [];const date=Jst.date(own.first+n*86400000),d=delivered(body,date);if(!d)throw Error('索引と中身が合わない '+body+' '+date);return [[id,body,date,d.answer.result.rows]];}));
    const picked=BODIES.flatMap(body=>[true,false].flatMap(some=>{const l=all.filter(w=>w[1]===body&&!!w[3].length===some);return Array.from({length:Math.min(dayChecks,l.length)},(_,i)=>l[Math.floor((i+.5)*l.length/Math.min(dayChecks,l.length))]);}));
    const again=await spread(browser,base,picked,(p,w)=>searchDay(p,w)),wrong=picked.filter((w,i)=>again[i].why||again[i].key!==own.keys[w[1]]||JSON.stringify(again[i].result.rows)!==JSON.stringify(w[3]));
    say('配っている日',all.length,'確かめた日',picked.length,'違った日',wrong.length);for(const w of wrong)console.log('  違う',w[1],w[2]);if(wrong.length||!picked.length)throw Error(id+'は作り直す');continue;
   }
   if(own?.days&&!dayCount)throw Error(id+'は --days を付けて作る');
   if(dayCount){
    // 日付の近い順。途中の結果は日の順番で残すので、--days を変えても続きから使える。
    const wanted=Array.from({length:dayCount},(_,n)=>BODIES.map(body=>[id,body,Jst.date(from+n*86400000)])).flat(),tries=new Map();
    // 3回探しても確かめきれない日は配らず、画面がその場で探す。次に作る時はもう一度探す。
    const keep=work+id+'-day-'+named([from,searchDay.toString()]);
    wanted.forEach((_,i)=>{const f=keep+'-'+i+'.json';if(fs.existsSync(f)&&JSON.parse(fs.readFileSync(f,'utf8')).why)fs.rmSync(f);});
    const answers=await spread(browser,base,wanted,async(p,w)=>{const had=index.rules===rules&&delivered(w[1],w[2]);if(had)return {key:own.keys[w[1]],...had.answer};const a=await searchDay(p,w),k=w.join();tries.set(k,(tries.get(k)||0)+1);if(a.why&&tries.get(k)<3)throw Error(w[1]+' '+w[2]+' '+a.why);return a;},keep,pick);
    if(pick){for(const i of pick)console.log('  '+wanted[i].slice(1).join(' '),answers[i].why||'候補 '+answers[i].result.rows.length);say('探した',pick.length);continue;}
    const keys={},days={sun:[],moon:[]};let rows=0,size=0;const files=[];
    answers.forEach((a,i)=>{const [,body,date]=wanted[i];if(a.why){days[body].push(null);console.log('  配らない',body,date,a.why);return;}
     if((keys[body]||=a.key)!==a.key)throw Error('条件の形が日で違う '+date);
     const {key:_k,format:_f,preparedOn=today,...answer}=a,bytes=zlib.gzipSync(JSON.stringify({format:Cards.FORMAT,preparedOn,...answer}),{level:9});rows+=a.result.rows.length;size+=bytes.length;files.push([body+'-'+date+'.json.gz',bytes]);days[body].push(sha(bytes).slice(0,16));});
    if(files.length<wanted.length*.95)throw Error(id+'を書かない。確かめきれない日が多い');
    fs.mkdirSync(OUT+id,{recursive:true});for(const [name,bytes] of files)replace(OUT+id+'/'+name,bytes);
    publishEntry(id,{first:from,days,keys});const kept=new Set(files.map(f=>f[0]));for(const f of fs.readdirSync(OUT+id))if(/^(sun|moon)-\d{4}-\d\d-\d\d\.json\.gz$/.test(f)&&!kept.has(f))fs.rmSync(OUT+id+'/'+f);
    say('日',files.length+'/'+wanted.length,'候補',rows,Math.round(size/1024)+'KB');continue;
   }
   let file;
   if(only){const own=index.targets[id];if(!own)throw Error(id+'のカードがない');file=JSON.parse(zlib.gunzipSync(fs.readFileSync(OUT+id+'.json.gz')));}
   else{
    const PARTS=24,found=await kept(id+'-found-'+named([from,PARTS,findPlaces.toString().replace(/ \/\/ 調査済み[\s\S]*?return out;\}\n/,'')]),()=>spread(browser,base,Array.from({length:PARTS},(_,i)=>i),(p,part)=>p.evaluate(findPlaces,[id,part,PARTS,from])));
    found.push(...await kept(id+'-surveyed-'+named([from,findPlaces.toString()]),()=>spread(browser,base,[null],p=>p.evaluate(findPlaces,[id,null,1,from]))));
    const unique=new Map();for(const {places} of found)for(const p of places){const k=[p.observer.latitude,p.observer.longitude,p.observer.elevation].join();if(!unique.has(k)||p.row&&!unique.get(k).row)unique.set(k,p);}
    const list=[...unique.values()];say('立ち位置',list.length,'調べた地点',found.reduce((n,f)=>n+f.points,0));
    if(countOnly)continue;
    const groups=chunks(list,4),skies=(await spread(browser,base,groups,(p,g)=>p.evaluate(measureSky,[id,g]),work+id+'-sky-'+named([list,measureSky.toString()]))).flat();
    const filled=(await spread(browser,base,chunks(list.map((p,i)=>({observer:p.observer,surveyed:p.surveyed,...skies[i]})),4),(p,g)=>p.evaluate(fillGaps,[id,g]),work+id+'-gaps-'+named([skies,fillGaps.toString()]))).flat();
    filled.forEach((f,i)=>{skies[i].sky=f.sky;});say('隙間で直した所',filled.reduce((n,f)=>n+f.raised,0));
    const open=skies.reduce((n,s)=>n+s.sky.filter(v=>v===null).length,0);say('空の下端',skies.length,'調べきれない方位',open);
    const all=list.map((p,i)=>({...p,...skies[i]}));
    const {profiles,of}=shareShapes((await spread(browser,base,chunks(all.map(p=>p.observer),40),async(p,o)=>{await p.evaluate('globalThis.mergeSpans='+mergeSpans.toString());return p.evaluate(shapesOf,[id,o]);})).flat());all.forEach((p,i)=>{p.shape=of[i];});say('形',profiles.length);
    // 数えた時に候補にならなかった場所は、カードが確かと答える時刻で検索の判定を通し、その行を使う。1年通して確かな日が無ければ入れない。
    const missing=all.filter(p=>!p.row),times=(await spread(browser,base,chunks(missing,20),(p,g)=>p.evaluate(certainTimes,[id,profiles,g,from,370,3]))).flat();
    const asks=missing.flatMap((place,i)=>times[i].map(q=>({place,ask:{...q,whole:true}})));
    const rows=(await kept(id+'-rows-'+named([asks.map(a=>a.ask),confirm.toString()]),()=>spread(browser,base,chunks(asks.map(a=>a.ask),6),(p,g)=>p.evaluate(confirm,[id,g])))).flat();asks.forEach(({place},i)=>{place.row||=rows[i];});
    // 今の検索が出さない種類（歩道・種類不明）は、調査済みでも入れない。確かな日が1年無い場所と、確かめた日に検索の判定が通らなかった場所は、重なる日を今の検索へ回すためだけに残す。
    const KINDS=new Set(['viewpoint','plaza','park','riverbank']),made=all.filter(p=>p.row&&KINDS.has(p.row.placeKind));
    const doubtful=missing.filter(p=>!p.row&&KINDS.has(p.observer.placeKind)).map(p=>({...p,borderline:true,row:{assumedObserver:p.observer,place:{name:p.observer.name,latitude:p.observer.latitude,longitude:p.observer.longitude},quality:{}}}));
    say('候補の行を補った場所',missing.filter(p=>p.row).length,'すれすれだけの場所',doubtful.length,'入れない場所',all.length-made.length-doubtful.length);made.push(...doubtful);
    // 条件の鍵は画面が作るものをそのまま使う。
    const keys=await kept(id+'-keys',async()=>(await spread(browser,base,[0],async p=>{const out={};for(const body of BODIES){
     await p.evaluate(([t,b,d])=>{SkyMapUI.setTarget(t);const s=document.getElementById('skyMapBody');s.value=b;s.dispatchEvent(new Event('change',{bubbles:true}));SkyMapUI.setTime(Date.parse(d+'T12:00:00+09:00'));},[id,body,today]);await p.waitForTimeout(800);
     await p.evaluate(()=>document.dispatchEvent(new CustomEvent('astronotes-explore-open-sheet',{detail:{search:true}})));await p.waitForTimeout(800);out[body]=await p.evaluate(()=>globalThis.__places.planKey());}
     return out;}))[0]);
    // 対象の位置も画面のものを使う。
    const {latitude,longitude}=JSON.parse(keys.sun)[2],place0={latitude,longitude};
    for(const body of BODIES){const c=conditions(keys[body]);if(c?.targetId!==id||c.body!==body)throw Error('標準の条件を読めない: '+keys[body]);keys[body]=c.key;}
    const pack=settled=>({format:Cards.FORMAT,preparedOn:today,target:{id,...place0},keys,regions:found[0].cells,profiles,settled,
     ...sharedParts(made.map(({observer:_o,surveyed:_s,row,...p})=>({...p,azimuth:R3(p.azimuth*1000)/1000,angle:R3(p.angle*1000)/1000,distanceM:Math.round(p.distanceM*10)/10,row})))});
    const settled={first:from,sun:{},moon:{}},DAYS=Math.round(settle*365.25);file=pack(settled);
    const spans=BODIES.flatMap(body=>Array.from({length:Math.ceil(DAYS/120)},(_,i)=>[body,i*120,Math.min(DAYS,(i+1)*120)]));
    const open5=(await spread(browser,base,spans,(p,[body,a,b])=>p.evaluate(doubtfulDays,[file,body,a,b]),work+id+'-doubt-'+named([file,doubtfulDays.toString()]))).flat();
    // 同じ場所を続けて確かめると、読んだ地図を使い回せる。
    const jobsOf=open5.flatMap((d,i)=>d.doubtful.map(n=>({i,n,ask:{observer:made[n].row.assumedObserver,body:d.body,at:from+d.day*86400000}}))).sort((a,b)=>a.n-b.n);
    const solved=(await spread(browser,base,chunks(jobsOf.map(j=>j.ask),12),(p,g)=>p.evaluate(settlePlaces,[id,g]),work+id+'-settled-'+named([jobsOf.map(j=>j.ask),settlePlaces.toString()]))).flat();
    open5.forEach(d=>{settled[d.body][d.day]={doubtful:d.doubtful,unverified:0,hits:[]};});
    jobsOf.forEach(({i,n},j)=>{
     const d=open5[i],own=settled[d.body][d.day],{status,row,hits}=solved[j];if(['unverified','unknown'].includes(status))own.unverified++;
     if(row&&['latitude','longitude'].some(k=>Math.abs(row.assumedObserver[k]-made[n].row.assumedObserver[k])>1e-9))throw Error('立ち位置が動いた '+n);
     // 日の終わり（23:59:59.999）は秒に丸めると翌日の0時になる。その日のうちの最後の秒にする。
     for(const [at,begin,end] of hits){const last=Math.min(at,86399);own.hits.push([n,last,Math.min(begin,last),end]);}
     // すれすれだけの場所は一覧に出す行を持っていないので、ここで得た行を使う。
     if(row&&made[n].borderline&&!made[n].row.recommend)made[n].row=row;
    });
    file=pack(settled);const hitDays=open5.filter(d=>settled[d.body][d.day].hits.length).length;
    say('先に確かめた日',open5.length,'件',jobsOf.length,'候補のあった日',hitDays,'確かめられなかった件',solved.filter(s=>['unverified','unknown'].includes(s.status)).length);
   }
   // 抜き取りの確認。これから2年の、カードが確かと答えた候補から等間隔に選ぶ。
   const [asks]=await spread(browser,base,[0],p=>p.evaluate(sampleAnswers,[file,from,verify]));
   const checked=(await spread(browser,base,chunks(asks,8),(p,g)=>p.evaluate(confirm,[id,g]))).flat(),wrong=asks.filter((_,i)=>!checked[i].ok);
   say('確かめた候補',asks.length,'違った候補',wrong.length);for(const w of wrong)console.log('  違う',w.name,w.observer.latitude,w.observer.longitude,w.body,new Date(w.at).toISOString(),JSON.stringify(checked[asks.indexOf(w)]));
   // 反対向きの確認。カードが出ないと言い切った日に、今の検索が候補を出したら書かない。
   const [none]=await spread(browser,base,[0],p=>p.evaluate(sampleZeros,[file,from,zeros]));
   const shown=(await spread(browser,base,chunks(none,5),(p,g)=>p.evaluate(searchDays,[id,g]))).flat(),missed=none.filter((_,i)=>shown[i]);
   say('出ないと答えた日の確認',none.length,'見落とし',missed.length);
   for(const w of missed)console.log('  見落とし',w.kind,w.observer.name,w.observer.latitude,w.observer.longitude,w.body,Jst.date(w.at));
   if(wrong.length||!asks.length||missed.length||none.length<zeros)throw Error(id+'を書かない');
   if(!only){const bytes=zlib.gzipSync(JSON.stringify(file),{level:9});await publish(id,bytes,{hash:sha(bytes).slice(0,16),measured:MEASURED,keys:file.keys});say('場所',file.places.length,Math.round(bytes.length/1024)+'KB');}
  }
  if(only&&Object.keys(index.targets).some(id=>!targets.includes(id)))throw Error('確かめていない対象がある');
  if(countOnly)return;
  if(only)await locked(()=>{
   // 確かめている間に別の道具が書き換えたら、古い索引で上書きしない。
   if(fs.readFileSync(indexFile,'utf8')!==was||targets.some(id=>index.targets[id].hash&&!sha(fs.readFileSync(OUT+id+'.json.gz')).startsWith(index.targets[id].hash)))throw Error('確かめている間に索引かカードが変わった。やり直す');
   replace(indexFile,JSON.stringify({...index,rules,format:Cards.FORMAT})+'\n');
  });
  console.log('書いた',Object.keys(JSON.parse(fs.readFileSync(indexFile,'utf8')).targets).join('・'));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exit(1);});
