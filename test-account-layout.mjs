import {sourceHtml} from './tools/test-source.mjs';
import './tools/test-owner-adapter.mjs';
// アカウント画面は「ログイン方法」「安全」に分け、状態の右にそれを変える操作を置く（2026-10-15）。
// 以前は状態の文・端末・大きな釦が見出しなしで一列に並び、状態と操作が離れていた。
import {readFileSync} from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=sourceHtml();
const sheet=html.slice(html.indexOf('<dialog class="sheet" id="accountSheet"'),html.indexOf('</dialog>',html.indexOf('id="accountSheet"')));

// 概要は状態と入口だけ。変更操作は項目ごとの詳細に分離する。
const overview=sheet.slice(sheet.indexOf('data-account-view="overview"'),sheet.indexOf('data-account-view="passkeys"'));
let at=-1;for(const view of ['passkeys','password','recovery','history','sessions']){const i=overview.indexOf(`data-account-open="${view}"`);assert.ok(i>at);at=i;}
for(const id of ['addPasskey','enablePw','newRecovery','logoutAll','accountPasskeys']) assert.ok(!overview.includes(`id="${id}"`),`${id}は詳細だけに表示`);
for(const view of ['passkeys','password','recovery','history','sessions']) assert.match(sheet,new RegExp(`data-account-view="${view}"[^>]+hidden`));
assert.ok(!/class="card"/.test(sheet),'箱を重ねない');
assert.match(html,/showAccountView\('overview',true\);return;/,'詳細の戻るは概要へ');
assert.match(html,/accountSheet'\)\.close\(\);openSettings\(/,'概要から設定へ戻る');

const cut=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
const src=cut('async function openAccountSheet() {','// 履歴は詳細を開いたときだけ取得し')+cut('function nextStep(u) {','\n}\n')+'\n}';
function el(){return {dataset:{},hidden:false,textContent:'',innerHTML:'',className:'',classes:new Set(),setAttribute(){},classList:{toggle(n,on){on?this.s.add(n):this.s.delete(n);},contains(n){return this.s.has(n);}},querySelectorAll(){return [];}};}
async function open(me){
 const els={};const $=id=>{if(!els[id]){const e=el();e.classList.s=e.classes;els[id]=e;}return els[id];};
 const c={$,me,auth:{token:'test-user'},esc:s=>String(s),syncError:null,pushQueue:[],RECOVERY_LOW:3,showAccountView(view){$('accountSheet').dataset.accountView=view;},showSheet(){},renderPrivateEntry(){},adoptToken(){},accountFail(m){$('accountErr').textContent=m;$('accountErr').hidden=false;},syncNow:async()=>{},withPendingAction:(panel,button,action)=>action,apiCall:async()=>me};
 vm.createContext(c);vm.runInContext(src,c);await c.openAccountSheet();$.context=c;return $;
}
const base={loginId:'fixture-user',role:'user',ownerAdmin:false};

// パスキー0・パスワードのみ：パスキーの登録だけを塗る。薦めはパスキーの登録
{const $=await open({...base,credentials:[],hasPassword:true,recoveryCodes:9});
 assert.equal($('accountPasskeyState').textContent,'未登録');assert.equal($('accountPwState').textContent,'オン');assert.equal($('accountCodesState').textContent,'9件');
 assert.ok($('addPasskey').classes.has('primary'));assert.ok(!$('newRecovery').classes.has('primary'));
 assert.equal($('newRecovery').textContent,'回復コードを再発行');assert.equal($('pwSwitch').disabled,true);assert.match($('accountPwDetail').textContent,/先にパスキーを登録/);assert.equal($('enablePwWay').hidden,true);
 assert.match($('accountPasskeys').innerHTML,/まだ登録されていません/);assert.equal($('accountAdvice').hidden,false);assert.match($('accountAdvice').textContent,/パスキーを登録すると/);
 assert.match($('accountBody').innerHTML,/fixture-user/);assert.match($('accountBody').innerHTML,/同期できています/);}

// パスキー2・パスワード無効・回復コード0：回復コードの発行だけを塗る。端末は2行、それぞれ消せる
{const cred=(id,label)=>({id,label,created_at:Date.UTC(2026,9,1),last_used_at:null});
 const $=await open({...base,credentials:[cred('k1','iPhone'),cred('k2','Mac')],hasPassword:false,recoveryCodes:0});
 assert.equal($('accountPasskeyState').textContent,'2台');assert.equal($('accountPwState').textContent,'未設定');assert.equal($('accountCodesState').textContent,'0件');
 assert.ok(!$('addPasskey').classes.has('primary'));assert.ok($('newRecovery').classes.has('primary'));assert.equal($('newRecovery').textContent,'回復コードを発行');
 assert.equal($('pwSwitch').textContent,'オフ');assert.equal($('pwSwitch').disabled,false);assert.equal($('changePw').hidden,true);assert.equal($('enablePwWay').hidden,true);
 assert.equal(($('accountPasskeys').innerHTML.match(/data-delkey=/g)||[]).length,2);
 assert.equal($('accountAdvice').hidden,false);assert.equal($('accountAdvice').className,'warn');}

// パスキーと回復コードが揃い、パスワードは未設定：薦めは出さない
{const $=await open({...base,credentials:[{id:'k1',label:'iPhone'}],hasPassword:false,recoveryCodes:9});
 assert.equal($('accountAdvice').hidden,true);assert.ok(!$('addPasskey').classes.has('primary'));assert.ok(!$('newRecovery').classes.has('primary'));}

// パスキーがあれば切り替えられる。併用は責めない。値を残したオフは未設定と区別する
{const $=await open({...base,credentials:[{id:'k1',label:'iPhone'}],hasPassword:true,recoveryCodes:9});
 assert.equal($('pwSwitch').disabled,false);assert.equal($('pwSwitch').textContent,'オン');assert.equal($('changePw').hidden,false);assert.equal($('accountAdvice').hidden,true);}
{const $=await open({...base,credentials:[{id:'k1',label:'iPhone'}],hasPassword:false,passwordSaved:true,recoveryCodes:9});
 assert.equal($('accountPwState').textContent,'オフ');assert.equal($('pwSwitch').disabled,false);assert.equal($('changePw').hidden,false);assert.match($('accountPwDetail').textContent,/残っています/);}

console.log('ACCOUNT LAYOUT OK: order, back to settings, row states, single filled action, advice, passkey rows');

// Missing fields must be unavailable, never "undefined件" or an internal exception.
for(const me of [{}, {...base,hasPassword:true,recoveryCodes:3}, {...base,credentials:[],hasPassword:true,recoveryCodes:null}]){
 const $=await open(me);assert.equal($('accountSheet').dataset.accountReady,'false');assert.match($('accountErr').textContent,/アカウント情報を取得できませんでした/);assert.doesNotMatch($('accountErr').textContent,/undefined|TypeError|map/);assert.match($('accountBody').innerHTML,/再取得/);assert.equal(typeof $('accountRetry').onclick,'function');assert.equal($('accountCodesState').textContent,'');
}

// An older response must not overwrite a newer request or another signed-in user.
{
 const me={...base,credentials:[],hasPassword:true,recoveryCodes:3},$=await open(me),c=$.context,resolvers=[];
 c.apiCall=()=>new Promise(resolve=>resolvers.push(resolve));
 const old=c.openAccountSheet(),fresh=c.openAccountSheet();resolvers[0]({...me,loginId:'old'});await old;assert.equal($('accountSheet').dataset.accountReady,'false');resolvers[1]({...me,loginId:'fresh'});await fresh;assert.match($('accountBody').innerHTML,/fresh/);
 const stale=c.openAccountSheet();c.auth.token='different-user';resolvers[2]({...me,loginId:'previous-owner'});await stale;assert.equal($('accountSheet').dataset.accountReady,'false');assert.doesNotMatch($('accountBody').textContent,/previous-owner/);
}

// 2026-12-23: 入力させてから断らない。確認し直したら頼んだ画面へ戻し、別の人・閉じたあとは戻さない
{
 const src=cut('let accountReturn = null;','/** 利用権限は'),els={};let closed,now=Date.UTC(2026,11,23);
 const $=id=>els[id]??={dataset:{},hidden:false,open:false,value:'',textContent:'',focus(){},close(){this.open=false;},addEventListener(type,fn){closed=fn;}};
 const token=age=>Buffer.from(JSON.stringify({u:'u',a:now/1000-age*60})).toString('base64url')+'.sig';
 const c={$,auth:null,lastLoginId:null,atob,window:{PublicKeyCredential:{}},Date:{now:()=>now},showAuthPanel(){},showSheet(d){d.open=true;},authFail:(el,m)=>{el.textContent=m;}};
 vm.createContext(c);vm.runInContext(src+'\nglobalThis.t={loginIsStale,askReauth,takeAccountReturn};',c);
 const at=age=>{c.auth={loginId:'me',token:token(age)};return c.t.loginIsStale();};
 assert.equal(at(1),false);assert.equal(at(109),false);assert.equal(at(111),true);
 for(const bad of [null,{token:'x'},{token:'e30.sig'}]){c.auth=bad;assert.equal(c.t.loginIsStale(),false,'読めないときはサーバーに任せる');}
 const ask=(view,typed)=>{at(200);$('accountSheet').open=true;$('accountSheet').dataset.accountView=view;$('newAccPw').value=typed;c.t.askReauth();};
 ask('password','typed');assert.equal($('accountSheet').open,false);assert.match($('authReason').textContent,/まだ登録されていません。確認のため/);
 assert.deepEqual({...c.t.takeAccountReturn('me')},{loginId:'me',view:'password',form:true});assert.equal(c.t.takeAccountReturn('me'),null,'1回だけ');
 ask('sessions','');assert.equal($('authReason').textContent,'確認のため、もう一度ログインしてください');assert.equal(c.t.takeAccountReturn('other'),null);assert.equal(c.t.takeAccountReturn('me'),null);
 ask('password','');closed();assert.equal(c.t.takeAccountReturn('me'),null,'ログインせずに閉じたら戻らない');
 $('accountSheet').open=false;c.t.askReauth();assert.equal(c.t.takeAccountReturn('me'),null,'管理画面からは戻さない');
 console.log('REAUTH RETURN OK');
}
