// 2026-12-23 UIレビューの再発防止: 重なりを確認していない時刻を重なると言わない／説明なしに日時を戻さない／今日の終わった候補を先頭に出さない
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';
import {sourceDeclaration,sourceUnit} from './tools/test-source.mjs';
const S=createRequire(import.meta.url)('./astronotes-core.js');
const make=(names,out,deps={})=>new Function(...Object.keys(deps),names.map(sourceDeclaration).join('\n')+`\nreturn ${out};`)(...Object.values(deps));
const H=3600000,day=S.Cal.startOfDay(Date.parse('2026-12-23T12:00:00+09:00')),at=(h,m=0)=>day+h*H+m*60000;

test('重なりが未確認の見え方は、差も読み上げも「重なる」と言わない',()=>{
 const rel=make(['aimLookRel'],'aimLookRel');
 assert.equal(rel(0,null),'');assert.equal(rel(60000,null),'');assert.equal(rel(0),'重なる時刻');assert.equal(rel(-60000,'最接近'),'最接近1分前');
 assert.match(sourceUnit('src/features/explore/controller.js'),/light:'',atName:null\}/);
 assert.match(sourceUnit('src/features/framing/scene/render.js'),/spec\.atName === null \? "" :/);
});

test('月丼: 今日はこれからの候補が先、終わった候補は後ろ、代表時刻もこれからの回',()=>{
 const order=make(['planeOrderSpots'],'planeOrderSpots',{S,AstroNotesPlane:{quality:c=>c.q}});
 const spot=(id,hours)=>{const crossings=hours.map(h=>({at:at(h),windowMin:8,q:h===6?9:h===16?.5:.8,planes:1,path:`34L 着陸｜op${h}`}));
  return {id,crossings,best:crossings[0],windows:crossings.map(c=>({from:c.at-240000,to:c.at+240000}))};};
 const rows=[spot('past',[5]),spot('both',[6,16]),spot('next',[18])];
 const now=order(rows,day,at(13));
 assert.deepEqual(now.map(r=>[r.id,r.ended]),[['next',false],['both',false],['past',true]],'終わった良い回の点数で先頭にしない');
 const both=now[1];assert.equal(both.best.at,at(16));assert.equal(both.planes,1);assert.deepEqual(both.windows.map(w=>w.ended),[true,false]);
 assert.deepEqual(both.windows[0].routes,['34L 着陸'],'内部の運用コードを出さない');
 for(const other of [day-86400000,day+86400000])assert.deepEqual(order(rows,other,at(13)).map(r=>[r.id,r.ended]),[['past',false],['both',false],['next',false]]);
});

test('人工衛星: 選んだ日時より前へ戻さず、移したら「次の候補」と示せる',()=>{
 const run=(rows,now)=>{const iss={result:rows.map(t=>({at:t}))},issUi={at:now,anchor:now,beforeResults:now,moving:false},log=[],ISS_SAME_PASS=600000;
  const deps={iss,issUi,ISS_SAME_PASS,issEventAt:r=>r.at,issSelect:i=>log.push(i),issSelectAt:t=>log.push(['at',t]),issRefreshSelection(){}};
  make(['issSelectInitial'],'issSelectInitial',deps)();return {issUi,log,iss};};
 let r=run([at(1),at(20),at(30)],at(13));assert.equal(r.issUi.at,at(20));assert.equal(r.issUi.autoRow,r.iss.result[1]);assert.deepEqual(r.log,[1]);
 r=run([at(1)],at(13));assert.equal(r.issUi.at,at(13));assert.deepEqual(r.log,[['at',at(13)]]);
 r=run([at(13)-120000],at(13));assert.deepEqual(r.log,[0],'地点変更で数分ずれた同じ通過は選び直す');
});

test('重なる日: 終了の印は今日の過ぎた候補だけ',()=>{
 const src=readFileSync(new URL('./src/features/myplaces/22-opportunity-filters.inc',import.meta.url),'utf8');
 const fn=/function opportunityEnded[\s\S]*?\n\}/.exec(src)[0],ended=new Function('S',fn+';return opportunityEnded;')(S);
 assert.equal(ended({event:{at:at(5)}},at(13)),true);assert.equal(ended({event:{at:at(15)}},at(13)),false);
 assert.equal(ended({event:{at:at(12)},spatialWindow:{toAt:at(14)}},at(13)),false);assert.equal(ended({event:{at:at(-5)}},at(13)),false);
 assert.match(src,/last:opportunityEnded/);
});

test('地点を変えた読込の開始時に、地点名を新しい地点へ替える',()=>{
 assert.match(sourceUnit('src/features/forecast/load.js'),/if \(!bundle\) \{ renderPlaceHeading\(\);/);
 assert.match(sourceDeclaration('renderPlaceHeading'),/placeName[\s\S]*placeSub[\s\S]*renderDeckRow\(\)/);
});
