/* つなぐAIの許可画面。AIの窓口（astronotes-mcp）から、# の後ろに依頼番号を付けて開かれる。
   ここで決めるのは本人だけ。相手の名前と戻り先は、窓口が確かめてAPIに残したものを出す（URLからは読まない）。 */
(()=>{'use strict';
const $=id=>document.getElementById(id),local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
const API=local?'http://localhost:8787':'https://zekkei-api.okayu-sorami.workers.dev',GATEWAY=local?'http://localhost:8789':'https://astronotes-mcp.okayu-sorami.workers.dev';
const TOKEN_KEY='sorami.token',LOGIN_KEY='astronotes.rating.login',REQUEST_KEY='astronotes.connect.request';
let request='',account=null,sending=false,again=false;

function show(title,text,{login=false,retry=false}={}){
 $('ask').hidden=true;$('message').hidden=false;$('messageTitle').textContent=title;$('messageText').textContent=text;$('login').hidden=!login;again=login==='again';$('retry').hidden=!retry;$('messageTitle').focus({preventScroll:true});
}
// 本体と同じ順: 覚えたログイン、次にこのタブのログイン。
function storedAuth(){for(const box of['localStorage','sessionStorage']){try{const a=JSON.parse(window[box].getItem(TOKEN_KEY));if(typeof a?.token==='string'&&typeof a.loginId==='string')return a;}catch{}}return null;}
async function api(path,body){
 let res,data=null;
 try{res=await fetch(API+path,{method:'POST',headers:{authorization:'Bearer '+account.token,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});}
 catch{throw Object.assign(Error('通信できませんでした。電波の状態を確かめて、もう一度お試しください。'),{retry:true});}
 try{data=await res.json();}catch{}
 if(!res.ok)throw Object.assign(Error(data?.error||'通信できませんでした（'+res.status+'）'),{status:res.status,code:data?.code,retry:res.status>=500||res.status===429});
 return data;
}
function failed(e){
 if(e.code==='reauth_required')return show('もう一度ログインしてください','許可する前に、本人かどうかを確認します。ログインすると、この画面に戻ります。',{login:'again'});
 if(e.status===401)return show('ログインしてください','許可できるのは、AstroNotesにログインした本人だけです。',{login:true});
 if(e.status===403)return show('いまは使えません',e.message);
 if(e.status===410){forget();return show('つなぎ直してください',e.message);}
 show('確認できませんでした',e.message,{retry:!!e.retry});
}
const forget=()=>{try{sessionStorage.removeItem(REQUEST_KEY);}catch{}};
function goLogin(again){
 try{sessionStorage.setItem(REQUEST_KEY,request);sessionStorage.setItem(LOGIN_KEY,again?'connect-again':'connect');location.href='./';}
 catch{show('このブラウザでは続けられません','ブラウザの設定で、サイトのデータの保存を許可してください。');}
}
async function load(){
 if(!request)return show('AIの画面から始めてください','AIの設定でAstroNotesを登録すると、この画面が開きます。登録に使うURLは「設定」→「アカウント・ログイン」→「つないだAI」にあります。');
 account=storedAuth();if(!account)return failed({status:401});
 show('確認しています…','');
 try{
  const r=await api('/ai/connect/request',{request});
  $('askTitle').textContent=r.name+'をつなぎますか？';$('who').textContent=r.name+'（'+r.company+'）';$('returnsTo').textContent=r.local?'この端末のアプリ（'+r.returnsTo+'）':r.returnsTo;$('loginId').textContent=r.loginId;
  $('caution').textContent=r.local?'今この端末で、自分で'+r.name+'から始めた時だけ許可してください。相手が本物の'+r.name+'かどうかは、AstroNotesからは確かめられません。':'今、自分の'+r.name+'の画面から始めた時だけ許可してください。だれの'+r.name+'から始まった依頼かは、AstroNotesからは確かめられません。';
  $('personalNote').textContent='読んだ情報は、'+r.name+'を提供する'+r.company+'に渡ります。解除すると新しくは読めなくなりますが、渡した情報は取り消せません。';
  $('message').hidden=true;$('ask').hidden=false;$('askTitle').focus({preventScroll:true});
 }catch(e){failed(e);}
}
const scope=()=>document.querySelector('input[name="scope"]:checked').value;
// 追加は「自分の情報も読む」を選んだ時だけ選べる。範囲を戻したら、付けた印も外す
const sync=()=>{const own=scope()==='personal';$('personalNote').hidden=$('addBox').hidden=!own;if(!own)$('add').checked=false;
 $('can').textContent=$('add').checked?'AIができるのは、読むことと、予定とお気に入りを足すことだけです。書き換えと削除はできません。':'AIができるのは読むことだけです。追加・変更・削除はできません。';};
async function answer(decision){
 if(sending)return;let done=false;sending=true;for(const id of['allow','deny'])$(id).disabled=true;$('answerStatus').dataset.error='false';$('answerStatus').textContent='送信しています…';
 try{
  // 表示した後に別のアカウントへ替わっていたら、見ていた人の許可として送らない。
  const now=storedAuth();if(now?.loginId!==account.loginId)return void load();account=now;
  const {next}=await api('/ai/connect/answer',{request,decision,personal:scope()==='personal',add:$('add').checked}),to=new URL(next);
  if(to.origin!==GATEWAY||to.pathname!=='/connect/finish')throw Error('戻り先を確認できませんでした。AIの画面からつなぎ直してください。');
  forget();$('answerStatus').textContent='AIの画面へ戻ります…';done=true;location.replace(to.href);return;
 }catch(e){if(e.retry){$('answerStatus').textContent=e.message;$('answerStatus').dataset.error='true';}else failed(e);}
 finally{if(!done){sending=false;for(const id of['allow','deny'])$(id).disabled=false;}}
}
// 別のページの枠の中では、押させない（見えない枠を重ねて許可させる手口を防ぐ）。
if(window.top!==window.self){show('この画面は直接開いてください','別のページの中では、許可できません。');return;}
{
 const given=/^#r=([\w-]{43})$/.exec(location.hash)?.[1];
 try{request=given||sessionStorage.getItem(REQUEST_KEY)||'';if(given)sessionStorage.setItem(REQUEST_KEY,given);}catch{request=given||'';}
 // 依頼番号をアドレス欄と履歴に残さない。
 if(location.hash)history.replaceState(null,'',location.pathname);
}
$('login').onclick=()=>goLogin(again);$('retry').onclick=load;$('allow').onclick=()=>answer('approve');$('deny').onclick=()=>answer('deny');
for(const r of document.querySelectorAll('input[name="scope"]'))r.onchange=sync;$('add').onchange=sync;
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
sync();void load();
})();
