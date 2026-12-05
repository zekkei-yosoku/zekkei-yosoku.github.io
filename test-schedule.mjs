import {sourceHtml} from './tools/test-source.mjs';
// NOTEBOOK の予定（2026-10-20 ユーザー「超未来のこーゆー予定を保存しておくページが欲しい」「NOTEBOOK、タブは撮影地点と予定」）
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),Sch=require('./astronotes-schedule.js');
const mem=()=>{const m=new Map();return{read:(k,f)=>m.has(k)?JSON.parse(m.get(k)):f,write:(k,v)=>{m.set(k,JSON.stringify(v));return true;},m};};
const plan=(at,o='曽谷')=>({v:1,kind:'aim',t:{id:'skytree',name:'東京スカイツリー'},o:[o,35.74,139.93],body:'moon',part:'top',limb:'center',matchMode:'overlap',at});
const validate=p=>p?.kind==='aim'&&Number.isFinite(p.at)?p:null;
test('直接保存は同じ全条件なら書込せず、編集済み件名・時間・保存日を維持する',()=>{
 const m=mem();let writes=0;const s=Sch.create({...m,write:(...args)=>{writes++;return m.write(...args);},validate,now:()=>1000});
 const p={...plan(2e12),l:{focal:50},pan:[0,0],air:'auto'};
 s.add({value:p,title:'編集した件名',start:2e12-1000,end:2e12+2000});const before=JSON.stringify(s.list());assert(s.find(p));
 const r=s.add({value:p,title:'自動件名',start:2e12-900000,end:2e12+900000,preserveExisting:true});assert(r.ok&&r.already);assert.equal(writes,1);assert.equal(JSON.stringify(s.list()),before);
 for(const change of [{l:{focal:100}},{pan:[.2,0]},{air:'none'},{timelapse:{interval:5,count:10,fps:24}}]){const q={...p,...change};assert.equal(s.find(q),null);assert(s.add({value:q,start:2e12,end:2e12+1000,preserveExisting:true}).ok);}
 assert.equal(s.list().length,5);assert.equal(s.list()[0].title,'編集した件名');
});
test('保存・同じ条件は更新・近い順・消す・アカウントごと',()=>{
 const s=mem();let who='a';const st=Sch.create({...s,validate,scope:()=>who,now:()=>1000});
 const a=st.add({value:plan(2e12),title:'満月とスカイツリー',start:2e12,end:2e12+1800000});assert.ok(a.ok&&!a.updated);
 assert.ok(st.add({value:plan(1.9e12),title:'早い方',start:1.9e12,end:1.9e12}).ok);
 const again=st.add({value:plan(2e12),title:'件名を変えた',start:2e12,end:2e12});assert.ok(again.updated);
 const rows=st.list();assert.deepEqual(rows.map(r=>r.title),['早い方','件名を変えた']);
 assert.ok(st.remove(rows[0].id));assert.equal(st.list().length,1);
 who='b';assert.equal(st.list().length,0,'別アカウントの予定は見えない');
});
test('壊れた行・検証に通らない値・開始日時の無い保存は受け付けない',()=>{
 const s=mem();const st=Sch.create({...s,validate,scope:()=>'x'});
 assert.equal(st.add({value:{kind:'detail'},start:1}).ok,false);assert.equal(st.add({value:plan(1),start:NaN}).ok,false);
 s.write(Sch.KEY+'x',[{id:'ok',value:plan(5),title:'t',start:5,end:4,savedAt:1},{id:1,value:plan(5),start:5,savedAt:1},{id:'bad',value:{kind:'x'},start:5,savedAt:1}]);
 const r=st.list();assert.equal(r.length,1);assert.equal(r[0].end,5,'終了が開始より前なら開始に揃える');
});
test('画面：記録の帯、撮影地点／予定のタブ、予定シートの保存ボタン、予定タブでは＋を隠す',()=>{
 const h=sourceHtml(),p=fs.readFileSync(new URL('./astronotes-plan.js',import.meta.url),'utf8'),c=fs.readFileSync(new URL('./astronotes-flair.css',import.meta.url),'utf8');
 assert.match(h,/role="tab" id="notebookPointsTab"[^>]*>撮影地点<\/button><button[^>]*id="notebookTargetsTab"[^>]*>対象<\/button><button[^>]*id="notebookOpportunitiesTab"[^>]*>重なる日<\/button><button[^>]*id="notebookPlansTab"[^>]*>予定<\/button>/);
 assert.match(h,/<script src="astronotes-schedule\.js\?v=\d+"><\/script>\s*<script src="astronotes-plan\.js/);
 assert.match(p,/id="planKeep" hidden>記録の予定に保存<\/button>/);assert.match(p,/\$\('planKeep'\)\.hidden=!localSave\|\|!keep\|\|!canKeep\(\)\|\|current\?\.payload\?\.kind!=='aim'/);
 assert.match(c,/content:"記録" \/ ""/);assert.doesNotMatch(c,/LOGBOOK/);// 2026-10-21: ＋を撮影地点パネル内へ移し、見出しの高さをタブで変えない。
 const m=fs.readFileSync(new URL('./astronotes-myplaces.js',import.meta.url),'utf8');assert.match(m,/actions\.append\(edit,add\)/);assert.doesNotMatch(m,/heading\.append\(add\)/);
 assert.match(h,/撮影地点と見えたもの、これからの予定を残す/);
});
test('予定の使い方は0件のときだけ、保存先の説明はデータの控えの中（2026-10-20 ユーザー「出し方を変えた方がいいのも最適化して」）',()=>{
 const h=sourceHtml(),m=fs.readFileSync(new URL('./astronotes-myplaces.js',import.meta.url),'utf8');
 assert.match(h,/if\(!rows\.length\)\{const how=/);assert.doesNotMatch(h,/intro\.textContent='構図で見つけた重なりを/);
 assert.match(m,/transferMessage\('地点・高さ・対象・天体を保存します。'\)/);assert.doesNotMatch(m,/のブラウザに保存します。撮影地点の名前・代表位置（お気に入り）は同期します。'; host\.append\(note\)/);
});

test('F03 capacity rejects early/late additions without removing existing plans, while edits remain available',()=>{const s=mem();let n=0;const st=Sch.create({...s,validate,scope:()=>'limit',limit:200,now:()=>++n});for(let i=0;i<200;i++)assert(st.add({value:plan(2e12+i*86400000),title:'existing '+i,start:2e12+i*86400000}).ok);const before=JSON.stringify(st.list());for(const at of [1.9e12,2.5e12]){const r=st.add({value:plan(at),title:'new',start:at});assert.equal(r.ok,false);assert.match(r.error,/200件/);assert.equal(JSON.stringify(st.list()),before)}const row=st.list()[0];assert(st.add({...row,title:'edited'}).ok);assert.equal(st.list().length,200);assert.equal(st.list()[0].title,'edited');assert(st.remove(st.list()[0].id));assert(st.add({value:plan(1.9e12),title:'new after removal',start:1.9e12}).ok)});
test('F03 more than 200 received plans may be updated but are never silently truncated',()=>{const s=mem();s.write(Sch.KEY+'many',Array.from({length:205},(_,i)=>({id:'p'+i,value:plan(2e12+i),title:'p'+i,start:2e12+i,end:2e12+i,savedAt:1})));const st=Sch.create({...s,validate,scope:()=>'many'});const row=st.list()[0];assert(st.add({...row,title:'edited'}).ok);assert.equal(st.list().length,205);assert.equal(st.add({value:plan(3e12),start:3e12}).ok,false);assert.equal(st.list().length,205)});

test('F03 unsupported received rows and long titles are preserved by unrelated add/remove',()=>{const s=mem(),unknown={id:'future',value:{kind:'future'},title:'x'.repeat(250),start:2e12,end:2e12,savedAt:1};s.write(Sch.KEY+'preserve',[unknown]);const st=Sch.create({...s,validate,scope:()=>'preserve'});const r=st.add({value:plan(1.9e12),start:1.9e12});assert(r.ok);assert.deepEqual(s.read(Sch.KEY+'preserve',[]).find(x=>x.id==='future'),unknown);st.remove(r.row.id);assert.deepEqual(s.read(Sch.KEY+'preserve',[]),[unknown]);});
