// つなぐAIの許可（2026-12-30）を、手元だけの API・窓口（wrangler dev）と実Chromeで通しで確かめる。
// 架空の利用者だけを使い、APIの写しを一時フォルダに作る。本番のAPI・データには触れない。
// 窓口は、相手（Claude）が公開している文書を1回だけ取りに行く。AI側の戻り先は、この検査が受け取る。
//   AI_API_DIR=<APIの作業コピー> OUT=<画像の置き場所> node tools/test-ai-connect.cjs
const{chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const{spawn,execFileSync}=require('node:child_process');const{pathToFileURL}=require('node:url');
require('./no-open-meteo.cjs');const{collectPageErrors}=require('./page-errors.cjs');
const src=process.env.AI_API_DIR,web=path.resolve(__dirname,'..'),out=process.env.OUT||fs.mkdtempSync(path.join(os.tmpdir(),'ai-connect-'));
if(!src||!fs.existsSync(path.join(src,'wrangler.mcp.toml')))throw Error('AI_API_DIR に、窓口のある API の作業コピーを指定してください');
fs.mkdirSync(out,{recursive:true});
const SITE='http://localhost:8899',API='http://localhost:8787',GW='http://localhost:8789',PW='Tsukiyo-no-Kumo-Sagashi7',BACK='http://localhost:8898/callback';
const WEB='https://claude.ai/oauth/mcp-oauth-client-metadata',CODE='https://claude.ai/oauth/claude-code-client-metadata',WEBBACK='https://claude.ai/api/mcp/auth_callback';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-connect-api-')),state=path.join(dir,'state'),secret=crypto.randomBytes(32).toString('hex'),kids=[],servers=[];
const note=m=>console.log('  ok  '+m),wait=ms=>new Promise(r=>setTimeout(r,ms));
const stop=()=>{for(const k of kids)try{process.kill(-k.pid);}catch{}for(const s of servers)s.close();};
process.on('exit',stop);
function wrangler(args,name){const log=fs.openSync(path.join(out,name+'.log'),'w'),k=spawn(path.join(dir,'node_modules/.bin/wrangler'),args,{cwd:dir,detached:true,stdio:['ignore',log,log],env:{...process.env,CI:'1',WRANGLER_SEND_METRICS:'false'}});kids.push(k);}
async function up(url){for(let i=0;i<120;i++){try{await fetch(url,{signal:AbortSignal.timeout(2000)});return;}catch{await wait(250);}}throw Error('起動しない: '+url);}
function serve(port,handler){return new Promise((ok,ng)=>{const s=http.createServer(handler);s.on('error',ng);s.listen(port,'localhost',()=>{servers.push(s);ok();});});}
const TYPES={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',txt:'text/plain',webmanifest:'application/json'};
let dbFile;const q=s=>s.replaceAll("'","''");
const sql=s=>execFileSync('sqlite3',['-cmd','.timeout 5000','-json',dbFile,s],{encoding:'utf8'}),rows=s=>JSON.parse(sql(s)||'[]');
async function api(p,token,body){const r=await fetch(API+p,{method:body===undefined?'GET':'POST',headers:{origin:SITE,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,data:await r.json()};}
let issue;const uid=id=>rows(`SELECT id,session_epoch e FROM users WHERE login_id='${q(id)}'`)[0];
const session=async(id,age=0)=>{const u=uid(id);return issue(secret,u.id,u.e,3600,age?Math.floor(Date.now()/1000)-age:null);};
const pkce=()=>{const v=crypto.randomBytes(32).toString('base64url');return{v,c:crypto.createHash('sha256').update(v).digest('base64url')};};
const start=(c,client=CODE,back=BACK)=>GW+'/authorize?'+new URLSearchParams({response_type:'code',client_id:client,redirect_uri:back,state:'st',scope:'candidates:read',resource:GW+'/mcp',code_challenge:c,code_challenge_method:'S256'});
const swap=async(code,v,client=CODE,back=BACK)=>{const r=await fetch(GW+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code,client_id:client,redirect_uri:back,code_verifier:v,resource:GW+'/mcp'})});return{status:r.status,data:await r.json()};};
const call=async(t,method,params)=>{const r=await fetch(GW+'/mcp',{method:'POST',headers:{authorization:'Bearer '+t,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const x=await r.text();return{status:r.status,data:x?JSON.parse(x):null};};

async function context(b,opts={},token=null,id='testadmin'){
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:844},...opts});
 // 外へは出さない（転送の行き先も、Chromeの名前解決で止める）。Web版の戻り先は、送ろうとしたURLだけを読む
 await c.route(u=>!['localhost'].includes(u.hostname),r=>r.abort());
 if(token)await c.addInitScript(([o,a])=>{if(location.origin===o&&!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');localStorage.setItem('sorami.token',JSON.stringify(a));}},[SITE,{token,loginId:id,role:'user',tools:[]}]);
 c.setDefaultTimeout(12000);const p=await c.newPage(),errors=[];collectPageErrors(p,errors);return{c,p,errors};
}
const asked=p=>p.locator('#ask:not([hidden])').waitFor();
const said=async(p,re)=>{await p.waitForFunction(s=>document.getElementById('message')?.hidden===false&&new RegExp(s).test(document.getElementById('messageTitle').textContent),re.source);};
async function layout(p,label){const x=await p.evaluate(()=>({over:document.documentElement.scrollWidth-innerWidth,small:[...document.querySelectorAll('button,.connect-scope label')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().height<44).map(e=>e.id||e.textContent),fs:Math.min(...[...document.querySelectorAll('main *')].filter(e=>e.getClientRects().length&&e.childElementCount===0&&e.textContent.trim()).map(e=>parseFloat(getComputedStyle(e).fontSize)))}));assert(x.over<=0,label+' 横にはみ出す');assert.deepEqual(x.small,[],label+' 押す所が小さい');assert(x.fs>=11.5,label+' 文字が小さい '+x.fs);}

(async()=>{
 // --- 準備
 for(const n of fs.readdirSync(src))if(!['node_modules','.wrangler','.dev.vars','.env','.git'].includes(n))fs.cpSync(path.join(src,n),path.join(dir,n),{recursive:true});
 fs.symlinkSync(fs.realpathSync(path.join(src,'node_modules')),path.join(dir,'node_modules'));
 fs.writeFileSync(path.join(dir,'.dev.vars'),`SESSION_SECRET=${secret}\nEDGE_LIMIT_OFF=1\n`);
 let toml=fs.readFileSync(path.join(dir,'wrangler.mcp.toml'),'utf8').replace(/\[\[kv_namespaces\]\][^\[]*/,'');
 fs.mkdirSync(path.join(dir,'gw'));fs.writeFileSync(path.join(dir,'gw/wrangler.toml'),toml.replace('main = "','main = "../').replace('directory = "','directory = "../')+'\n[[kv_namespaces]]\nbinding = "OAUTH_KV"\nid = "local"\n');
 execFileSync(path.join(dir,'node_modules/.bin/wrangler'),['d1','execute','zekkei','--local','--persist-to',state,'--file','schema.sql'],{cwd:dir,stdio:'ignore',env:{...process.env,CI:'1',WRANGLER_SEND_METRICS:'false'}});
 const d1=path.join(state,'v3/d1/miniflare-D1DatabaseObject');dbFile=fs.readdirSync(d1).filter(f=>f.endsWith('.sqlite')&&f!=='metadata.sqlite').map(f=>path.join(d1,f))[0];
 // API と窓口は1つのプロセスで動かす（別々だと同じDBファイルを取り合い、本番に無い「locked」が出る）。前に振り分け役を置く
 const vars=(f,v)=>{const t=fs.readFileSync(f,'utf8');let n=t;for(const[k,x]of Object.entries(v)){const re=new RegExp('^'+k+' = .*$','m');n=re.test(n)?n.replace(re,`${k} = "${x}"`):n.replace(/^\[vars\]$/m,`[vars]\n${k} = "${x}"`);}fs.writeFileSync(f,n);};
 vars(path.join(dir,'wrangler.toml'),{OWNER_LOGIN_ID:'testadmin',ALLOWED_ORIGIN:SITE,RP_ID:'localhost',AI_GATEWAY:GW});vars(path.join(dir,'gw/wrangler.toml'),{OWNER_LOGIN_ID:'testadmin',PUBLIC_ORIGIN:GW,SITE:SITE+'/'});
 fs.mkdirSync(path.join(dir,'front'));fs.writeFileSync(path.join(dir,'front/index.js'),`export default{fetch(q,e){const u=new URL(q.url),gw=q.headers.get('x-to')==='8789',h=new Headers(q.headers);h.delete('x-to');return(gw?e.GW:e.API).fetch(new Request('http://localhost:'+(gw?8789:8787)+u.pathname+u.search,new Request(q,{headers:h,redirect:'manual'})));}};`);
 fs.writeFileSync(path.join(dir,'front/wrangler.toml'),'name="front"\nmain="index.js"\ncompatibility_date="2026-09-01"\n[[services]]\nbinding="API"\nservice="zekkei-api"\n[[services]]\nbinding="GW"\nservice="astronotes-mcp"\n');
 wrangler(['dev','-c','front/wrangler.toml','-c','wrangler.toml','-c','gw/wrangler.toml','--local','--persist-to',state,'--port','8786','--inspector-port','9286'],'server');
 for(const port of[8787,8789])await serve(port,(q,r)=>{const u=http.request({host:'localhost',port:8786,path:q.url,method:q.method,headers:{...q.headers,'x-to':String(port)}},a=>{r.writeHead(a.statusCode,a.headers);a.pipe(r);});u.on('error',()=>{r.destroy();});q.pipe(u);});
 await serve(8899,(q,r)=>{const f=path.join(web,decodeURIComponent(new URL(q.url,SITE).pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(web+path.sep)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();}r.writeHead(200,{'content-type':TYPES[f.split('.').pop()]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(r);});
 await serve(8898,(q,r)=>{r.writeHead(200,{'content-type':'text/html'});r.end('<title>back</title>');});
 await Promise.all([up(API+'/'),up(GW+'/')]);({issueSession:issue}=await import(pathToFileURL(path.join(dir,'src/auth.js'))));
 for(const id of['testadmin','testother']){sql(`INSERT OR REPLACE INTO allowed_signups(login_id,note,created_at)VALUES('${id}','e2e',0);DELETE FROM auth_attempts;`);const r=await api('/signup',null,{loginId:id,password:PW});assert.equal(r.status,200,JSON.stringify(r.data));}
 sql("UPDATE users SET role='admin' WHERE login_id='testadmin'");const mode=v=>sql(`INSERT INTO settings(key,value,updated_at)VALUES('ai_connect','${v}',1) ON CONFLICT(key) DO UPDATE SET value='${v}'`);
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']});const token=await session('testadmin');

 // --- 停止中（公開した直後の状態）
 let r=await fetch(start(pkce().c),{redirect:'manual'});assert.equal(r.status,503);assert.equal((await fetch(GW+'/mcp',{method:'POST',body:'{}'})).status,401);
 for(const f of['/index.json','/astronotes-ai-candidates/index.json',...fs.readdirSync(path.join(src,'ai-candidates')).map(n=>'/'+n)])assert.equal((await fetch(GW+f)).status,404,'答えのファイルは直接読めない '+f);
 note('スイッチが切なら始められない。答えのファイルは直接読めない');mode('owner');

 const flows=[];const flow=(name,fn)=>flows.push(fn().then(()=>note(name),async e=>{for(const c of b.contexts())for(const p of c.pages())await p.screenshot({path:path.join(out,'失敗-'+flows.length+'-'+b.contexts().indexOf(c)+'.png')}).catch(()=>{});throw Object.assign(e,{message:name+': '+e.message});}));
 flow('未ログイン→ログイン→同じ依頼へ戻る→撮影候補だけ許可→鍵で読める。本人の情報は読めない',async()=>{
  const{c,p,errors}=await context(b),k=pkce();await p.goto(start(k.c));await said(p,/ログインしてください/);assert(!p.url().includes('#'),'依頼番号を残さない');await p.screenshot({path:path.join(out,'login.png'),fullPage:true});
  await p.locator('#login').click();await p.locator('#authSheet[open]').waitFor();await p.fill('#authId','testadmin');await p.fill('#authPw',PW);await p.locator('#pwLogin').click();
  await p.waitForURL('**/connect.html');await asked(p);assert.equal(await p.locator('#loginId').textContent(),'testadmin');assert.match(await p.locator('#returnsTo').textContent(),/この端末のアプリ（localhost）/);assert.match(await p.locator('#caution').textContent(),/自分でClaude Codeから始めた時だけ/);
  assert(await p.locator('input[value=candidates]').isChecked());assert(await p.locator('#personalNote').isHidden());await p.locator('#allow').click();await p.waitForURL(u=>u.href.startsWith(BACK));
  const u=new URL(p.url());assert.equal(u.searchParams.get('state'),'st');const t=await swap(u.searchParams.get('code'),k.v);assert.equal(t.status,200,JSON.stringify(t.data));
  const tools=(await call(t.data.access_token,'tools/list')).data.result.tools.map(x=>x.name);assert(tools.includes('find_shots')&&!tools.includes('my_places'),tools.join());
  const cov=await call(t.data.access_token,'tools/call',{name:'find_shots',arguments:{}});assert(!cov.data.result.isError,JSON.stringify(cov.data));assert.deepEqual(errors,[]);await c.close();});
 flow('自分の情報も読む（Web版Claude）→渡る先の説明→許可→一覧に出る→解除→すぐ読めない',async()=>{
  const{c,p,errors}=await context(b,{},token),k=pkce();await p.goto(start(k.c,WEB,WEBBACK));await asked(p);assert.equal(await p.locator('#returnsTo').textContent(),'claude.ai');
  await p.locator('input[value=personal]').check();assert.match(await p.locator('#personalNote').textContent(),/Claudeを提供する.*に渡ります.*取り消せません/);const sent=p.waitForRequest(r=>r.url().startsWith(WEBBACK));await p.locator('#allow').click();const back=new URL((await sent).url());while(!p.url().startsWith('chrome-error:'))await wait(50);await wait(300);
  const t=await swap(back.searchParams.get('code'),k.v,WEB,WEBBACK);assert.equal(t.status,200,JSON.stringify(t.data));const at=t.data.access_token;
  assert((await call(at,'tools/list')).data.result.tools.some(x=>x.name==='my_places'));
  await p.goto(SITE+'/');await p.waitForFunction(()=>document.getElementById('authButton'));await p.waitForTimeout(800);await p.evaluate(()=>document.getElementById('authButton').click());await p.locator('#appSettings[open]').getByText('アカウント・ログイン').click();await p.locator('#accountAiNav:visible').click();
  const row=p.locator('#accountAiList .fav-row',{hasText:/自分の情報追加：できない/});await row.waitFor();await p.waitForTimeout(400);await p.screenshot({path:path.join(out,'account.png')});
  p.once('dialog',d=>d.dismiss());await row.locator('button').click();assert.equal((await call(at,'tools/list')).status,200,'取り消したら残る');
  p.once('dialog',d=>{assert.match(d.message(),/取り消せません/);d.accept();});await row.locator('button').click();await row.waitFor({state:'detached'});assert.equal((await call(at,'tools/list')).status,401);assert.deepEqual(errors,[]);await c.close();});
 flow('Muse→相手と戻り先の表示→許可→鍵で読める。一覧に名前が出る',async()=>{
  const home='https://agent.meta.ai/api/hatch/oauth/callback',{c,p,errors}=await context(b,{},token),k=pkce();
  await p.goto(SITE+'/');await p.waitForTimeout(800);await p.evaluate(()=>document.getElementById('authButton').click());await p.locator('#appSettings[open]').getByText('アカウント・ログイン').click();await p.locator('#accountAiNav:visible').click();
  await p.evaluate(()=>{window.copied=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.copied.push(t);}}});});const link=new URL(await p.locator('#accountAiClaude:visible').getAttribute('href')),mcpUrl=await p.locator('#accountAiUrl').textContent();assert.equal(link.origin+link.pathname,'https://claude.ai/customize/connectors');assert.deepEqual(Object.fromEntries(link.searchParams),{modal:'add-custom-connector',connectorName:'AstroNotes',connectorUrl:mcpUrl});await p.locator('#accountAiCodeAsk').click();await p.locator('#accountAiCodeAsk',{hasText:'コピーしました'}).waitFor();assert((await p.evaluate(()=>window.copied.pop())).includes('claude mcp add --transport http --scope user astronotes '+mcpUrl));await p.locator('#accountAiMuseAsk:visible').click();await p.locator('#accountAiMuseAsk',{hasText:'コピーしました'}).waitFor();const ask=await p.evaluate(()=>window.copied[0]);assert(ask.includes('https://astronotes-mcp.okayu-sorami.workers.dev/mcp')&&ask.includes('candidates:read')&&!ask.includes('astronotes-muse-'),ask);
  await p.locator('#accountAiMuseIssue:visible').click();await p.locator('#accountAiMuseId:visible').waitFor();const old=await p.locator('#accountAiMuseId').textContent();assert.match(old,/^astronotes-muse-[\w-]{43}$/);assert(await p.locator('#accountAiMuseIssue').isHidden());
  p.once('dialog',d=>d.dismiss());await p.locator('#accountAiMuseRenew').click();await wait(300);assert.equal(await p.locator('#accountAiMuseId').textContent(),old,'取り消したら変わらない');
  p.once('dialog',d=>{assert.match(d.message(),/今つないでいるMuseは切れます/);d.accept();});await p.locator('#accountAiMuseRenew').click();await p.waitForFunction(o=>{const t=document.getElementById('accountAiMuseId').textContent;return t&&t!==o;},old);const MUSE_ID=await p.locator('#accountAiMuseId').textContent();
  await p.locator('#accountAiMuseCopy').click();await p.waitForFunction(()=>window.copied.length===2);assert.equal(await p.evaluate(()=>window.copied[1]),MUSE_ID);await p.waitForTimeout(2100);await p.locator('#accountAiMuseId').scrollIntoViewIfNeeded();await p.screenshot({path:path.join(out,'muse-id.png')});assert.equal((await fetch(start(k.c,old,home),{redirect:'manual'})).status,400,'前のIDは使えない');
  await p.goto(start(k.c,MUSE_ID,home));await asked(p);assert.equal(await p.locator('#askTitle').textContent(),'Museをつなぎますか？');assert.equal(await p.locator('#who').textContent(),'Muse（Meta）');assert.equal(await p.locator('#returnsTo').textContent(),'agent.meta.ai');
  assert(await p.locator('input[value=candidates]').isChecked());await p.locator('input[value=personal]').check();assert.match(await p.locator('#personalNote').textContent(),/Museを提供するMetaに渡ります/);assert.match(await p.locator('#caution').textContent(),/自分のMuseの画面から始めた時だけ.*確かめられません/);await layout(p,'Muse');await p.screenshot({path:path.join(out,'muse.png'),fullPage:true});await p.locator('input[value=candidates]').check();
  const sent=p.waitForRequest(r=>r.url().startsWith(home));await p.locator('#allow').click();const t=await swap(new URL((await sent).url()).searchParams.get('code'),k.v,MUSE_ID,home);assert.equal(t.status,200,JSON.stringify(t.data));
  const names=(await call(t.data.access_token,'tools/list')).data.result.tools.map(x=>x.name);assert(names.includes('find_shots')&&!names.includes('my_places'));assert((await api('/ai/grants',token)).data.grants.some(g=>g.name==='Muse'&&!g.personal));assert.deepEqual(errors,[]);await c.close();});
 flow('予定とお気に入りの追加も許す→足した予定が本人の画面に相手の名前つきで出て、×で消せる',async()=>{
  const{c,p,errors}=await context(b,{},token),k=pkce();await p.goto(start(k.c));await asked(p);assert(await p.locator('#addBox').isHidden(),'撮影候補だけの時は選べない');
  await p.locator('input[value=personal]').check();assert(!await p.locator('#add').isChecked(),'初めは選ばれていない');assert.match(await p.locator('#can').textContent(),/読むことだけ/);await p.locator('#add').check();assert.match(await p.locator('#can').textContent(),/足すことだけ/);await layout(p,'追加');await p.screenshot({path:path.join(out,'ask-add.png'),fullPage:true});
  await p.locator('input[value=candidates]').check();await p.locator('input[value=personal]').check();assert(!await p.locator('#add').isChecked(),'範囲を戻したら外れる');await p.locator('#add').check();
  await p.locator('#allow').click();await p.waitForURL(u=>u.href.startsWith(BACK));const t=await swap(new URL(p.url()).searchParams.get('code'),k.v);assert.equal(t.status,200);const run=async(name,a)=>{const x=(await call(t.data.access_token,'tools/call',{name,arguments:a})).data.result;assert(!x.isError,JSON.stringify(x));return x.structuredContent;};
  const shot=(await run('find_shots',{limit:1})).shots[0];assert((await run('add_plan',{id:shot.id})).added);assert((await run('add_place',{name:'検査の橋',latitude:35.111,longitude:139.111})).added);
  await p.goto(SITE+'/');await p.waitForFunction(()=>{const a=JSON.parse(localStorage.getItem('sorami.schedule.v1:testadmin')||'[]'),f=JSON.parse(localStorage.getItem('sorami.favorites')||'[]');return a.some(x=>x.by==='Claude Code')&&f.some(x=>x.name==='検査の橋'&&x.subtitle==='Claude Codeが追加');});
  await p.evaluate(()=>{location.hash='#/records';});await p.locator('#notebookPlansTab:visible').click();const row=p.locator('#scheduleHub .schedule-row',{hasText:'Claude Codeが追加'});await row.waitFor();await p.waitForTimeout(400);await p.screenshot({path:path.join(out,'plan-by.png')});
  p.once('dialog',d=>d.accept());await row.locator('.history-remove').click();await row.waitFor({state:'detached'});for(let i=0;i<40&&rows("SELECT id FROM favorites WHERE id LIKE 'rec:plan:ai%' AND deleted=0").length;i++)await wait(250);assert.equal(rows("SELECT id FROM favorites WHERE id LIKE 'rec:plan:ai%' AND deleted=0").length,0,'消したことがサーバーへ届く');assert.deepEqual(errors,[]);await c.close();});
 flow('許可しない→AIへ断りが返り、記録は増えない',async()=>{
  const{c,p}=await context(b,{},token);await p.goto(start(pkce().c));await asked(p);await p.locator('#deny').click();await p.waitForURL(u=>u.href.startsWith(BACK));assert.equal(new URL(p.url()).searchParams.get('error'),'access_denied');await c.close();});
 flow('古いログインは、入り直してから同じ依頼を許可できる',async()=>{
  const{c,p}=await context(b,{},await session('testadmin',3*3600));await p.goto(start(pkce().c));await asked(p);await p.locator('#allow').click();await said(p,/もう一度ログイン/);
  // 入り直しをやめたら、許可画面へは戻らない（同じ確認の繰り返しにしない）
  await p.locator('#login').click();await p.locator('#authSheet[open]').waitFor();await p.locator('#authClose').click();await p.waitForTimeout(600);assert(!p.url().includes('connect.html'));await p.goto(SITE+'/connect.html');await asked(p);await p.locator('#allow').click();await said(p,/もう一度ログイン/);
  await p.locator('#login').click();await p.locator('#authSheet[open]').waitFor();await p.reload();await p.locator('#authSheet[open]').waitFor();await p.fill('#authPw',PW);await p.locator('#pwLogin').click();await p.waitForURL('**/connect.html');await asked(p);await p.locator('#allow').click();await p.waitForURL(u=>u.href.startsWith(BACK));assert(new URL(p.url()).searchParams.get('code'));await c.close();});
 flow('ログインせずに閉じたら戻らず、次のログインでも許可画面へ飛ばない',async()=>{
  const{c,p}=await context(b);await p.goto(start(pkce().c));await said(p,/ログインしてください/);await p.locator('#login').click();await p.locator('#authSheet[open]').waitFor();await p.locator('#authClose').click();await p.waitForTimeout(500);assert(!p.url().includes('connect.html'));assert.equal(await p.evaluate(()=>sessionStorage.getItem('astronotes.rating.login')),null);await c.close();});
 flow('対象外のアカウントには使えないと出て、アカウント画面にも入口が無い',async()=>{
  const{c,p}=await context(b,{},await session('testother'),'testother');await p.goto(start(pkce().c));await said(p,/いまは使えません/);
  await p.goto(SITE+'/');await p.waitForTimeout(800);await p.evaluate(()=>document.getElementById('authButton').click());await p.locator('#appSettings[open]').getByText('アカウント・ログイン').click();await p.locator('#accountSheet[data-account-ready=true]').waitFor();assert(await p.locator('#accountAiNav').isHidden());await c.close();});
 flow('使い終えた依頼・直接開いた・枠の中・別のブラウザで始めた依頼では許可できない',async()=>{
  const{c,p}=await context(b,{},token);const first=await fetch(start(pkce().c),{redirect:'manual'});assert.match(first.headers.get('set-cookie'),/^__Host-.*Secure; HttpOnly; SameSite=Lax/);
  await p.goto(first.headers.get('location'));await asked(p);await p.locator('#allow').click();await p.waitForURL(u=>u.pathname==='/connect/finish');assert.match(await p.locator('h1').textContent(),/つなげませんでした/);
  await p.goto(first.headers.get('location'));await said(p,/つなぎ直して/);await p.goto('about:blank');await p.goto(SITE+'/connect.html');await said(p,/AIの画面から始めて/);
  await p.goto(SITE+'/privacy.html');await p.evaluate(()=>{const f=document.createElement('iframe');f.src='connect.html';f.id='f';document.body.append(f);});const f=await(await p.waitForSelector('#f')).contentFrame();await f.waitForFunction(()=>/直接開いて/.test(document.getElementById('messageTitle').textContent));await c.close();});
 for(const colorScheme of['light','dark'])for(const[w,h]of[[320,700],[390,844],[1280,900]])flow(`見た目 ${w}px ${colorScheme}`,async()=>{
  const{c,p}=await context(b,{viewport:{width:w,height:h},colorScheme},token);await p.goto(start(pkce().c));await asked(p);await layout(p,w+colorScheme);await p.locator('input[value=personal]').check();await layout(p,w+colorScheme+'自分の情報');await p.screenshot({path:path.join(out,`ask-${w}-${colorScheme}.png`),fullPage:true});await c.close();});
 const done=await Promise.allSettled(flows);
 // --- 許可の途中で止めた時、ほかの端末をログアウトした時
 {const k=pkce(),{c,p}=await context(b,{},token);await p.goto(start(k.c));await asked(p);await p.locator('#allow').click();await p.waitForURL(u=>u.href.startsWith(BACK));const t=(await swap(new URL(p.url()).searchParams.get('code'),k.v)).data.access_token;assert.equal((await call(t,'tools/list')).status,200);
  mode('off');assert.equal((await call(t,'tools/list')).status,503);await p.goto(SITE+'/');await p.waitForTimeout(800);await p.evaluate(()=>document.getElementById('authButton').click());await p.locator('#appSettings[open]').getByText('アカウント・ログイン').click();await p.locator('#accountAiNav:visible').click();await p.locator('#accountAiPaused:visible').waitFor();assert(await p.locator('#accountAiNew').isHidden());await p.goto(SITE+'/connect.html#r='+'A'.repeat(43));await said(p,/いまは使えません/);mode('owner');assert.equal((await call(t,'tools/list')).status,200);
  const all=await api('/me/logout-all',token,{});if(all.status===200){assert.equal((await call(t,'tools/list')).status,401);note('停止は次の呼び出しから効き、戻せる。ほかの端末をログアウトすると接続も切れる');}else throw Error('全端末ログアウトの経路が違う '+all.status);await c.close();}
 await b.close();const bad=done.filter(x=>x.status==='rejected');for(const x of bad)console.error('  NG  '+x.reason.stack.split('\n').slice(0,6).join('\n      '));
 console.log(`${done.length-bad.length+2}/${done.length+2} 画像: ${out}`);process.exit(bad.length?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
