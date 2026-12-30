// 見え方：手前の建物が視界をふさぐ所で、月や太陽が何の断りもなく消えていた（2026-12-30）。全部隠れる時だけ断る。
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import vm from 'node:vm';
import {stripModuleSyntax} from './tools/source-modules.mjs';import {sourceHtml} from './tools/test-source.mjs';
createRequire(import.meta.url)('./astronotes-core.js');
const g=vm.createContext({AstroNotes:globalThis.AstroNotes});vm.runInContext(stripModuleSyntax(readFileSync('src/features/framing/scene/silhouette.js','utf8'))+'\nglobalThis.covered=aimLookCovered;',g);
const bearings=Array.from({length:81},(_,i)=>(350+i*.25)%360),town=f=>bearings.map((b,i)=>({angle:typeof f==='function'?f(b,i):f}));
const moon=(azimuth,altitude,more={})=>({azimuth,altitude,radius:.26,...more}),run=(rows,disc)=>g.covered(rows,bearings,.125,disc);
test('円盤の上の縁まで建物より下なら隠れる。少しでも出れば隠れない',()=>{
 assert.equal(run(town(5),moon(0,4)),true);assert.equal(run(town(5),moon(0,4.73)),true);
 assert.equal(run(town(5),moon(0,4.8)),false);assert.equal(run(town(5),moon(0,6)),false);
});
test('片側だけの建物、細いすき間、読めていない方位では隠れると言わない',()=>{
 assert.equal(run(town(b=>b<180?20:0),moon(0,4)),false);
 assert.equal(run(town((b,i)=>i===40?-Infinity:20),moon(0,4)),false);
 assert.equal(run(town((b,i)=>i===60?-Infinity:20),moon(0,4)),true);
 assert.equal(run(null,moon(0,4)),false);assert.equal(run([],moon(0,4)),false);
});
test('読んだ範囲の端と外、地平線の下では何も言わない',()=>{
 assert.equal(run(town(20),moon(350,4)),false);assert.equal(run(town(20),moon(100,4)),false);
 assert.equal(run(town(20),moon(0,-1)),false);
});
test('低空でつぶれた円盤は、つぶれた上の縁で比べる',()=>{
 assert.equal(run(town(5),moon(0,4.8,{upperRadius:.19})),true);assert.equal(run(town(5),moon(0,4.8)),false);
});
test('高い空では、円盤が掛かる方位の幅が広がる',()=>{
 const gap=town(b=>Math.abs(((b+180)%360)-180)>.8?0:80);
 assert.equal(run(gap,moon(0,5)),true);assert.equal(run(gap,moon(0,75)),false);
});
test('図の下へ出し、一度出した行の高さは残し、別の場所では消す',()=>{
 const html=sourceHtml();
 assert.match(html,/data-look-covered hidden/);assert.match(html,/は、手前の建物に隠れます/);
 assert.match(html,/covered\.style\.visibility = gone \? "" : "hidden"/);assert.match(html,/host\._coveredKey !== coveredKey/);
 assert.match(html,/note\.after\(covered\)/);
});
