// 継ぎ足しを増やさない検査（2026-12-07）。基準は tools/reuse-baseline.json、走査は tools/reuse-scan.mjs。
// 落ちたら基準を上げて通さない。既存の共通部品を使うか、共通部品を作ってから使う（src/00_編集と依存関係.md「継ぎ足しを防ぐ検査」）。
// 減らしたときも落ちる。基準を同じだけ下げる（数を残すと、後で同じ重複を戻せてしまう）。
import test from 'node:test';import assert from 'node:assert/strict';
import {read,FORMULAS,scanFormulas,scanDuplicates,scanFileLines} from './tools/reuse-scan.mjs';
const base=JSON.parse(read('tools/reuse-baseline.json'));

test('共通化した式を持ち主の外に書き足さない',()=>{
 const now=scanFormulas(),errors=[];
 for(const [name,{use}] of Object.entries(FORMULAS)){
  const known=base.formulas[name]||{};
  for(const f of new Set([...Object.keys(known),...Object.keys(now[name])])){
   const a=now[name][f]||0,b=known[f]||0;
   if(a>b)errors.push(`${name}: ${f} が ${b}→${a}。${use} を使う`);
   if(a<b)errors.push(`${name}: ${f} が ${b}→${a} に減った。tools/reuse-baseline.json を ${a} に下げる`);
  }
 }
 assert.deepEqual(errors,[]);
});

test('名前だけ違う同じ形の関数を増やさない',()=>{
 const now=scanDuplicates(base.duplicateFunctions.minNodes),{known,engineMirrors}=base.duplicateFunctions,errors=[];
 // 本体の外に2つ以上ある組は共通化する。外に1つだけで残りが計算本体の組（engineMirrors）は、本体が自己完結のため残る写しとして基準で管理する。
 for(const [hash,places] of now){const list=places.outside>1?known:engineMirrors;if(!(hash in list))errors.push(`新しい重複 ${hash}: ${places.join(' | ')}。${places.outside>1?'片方を共通部品にして両方から使う':'計算本体の関数を本体の外へ書き写さない。本体の公開関数か core を使う'}`);}
 for(const [name,list] of [['known',known],['engineMirrors',engineMirrors]])for(const hash of Object.keys(list))if(!now.has(hash))errors.push(`重複 ${hash}（${list[hash]}）が無くなった。tools/reuse-baseline.json の ${name} から消す`);
 assert.deepEqual(errors,[]);
});

test('大きいファイルをさらに大きくしない',()=>{
 const {limit,known}=base.fileLines,errors=[];
 for(const [f,n] of Object.entries(scanFileLines())){
  if(f in known){if(n>known[f])errors.push(`${f} が ${known[f]}→${n} 行。責務ごとに分けてから足す`);}
  else if(n>limit)errors.push(`${f} が ${n} 行（上限 ${limit}）。責務ごとに分ける`);
 }
 assert.deepEqual(errors,[]);
});
