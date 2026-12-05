import {sourceHtml} from './tools/test-source.mjs';
// 日付をまたぐ通り道と画角内の時刻（2026-10-20 ユーザー「日付を跨ぐ際に線が途切れる問題に対処して」）
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),Al=require('./astronotes-align.js');
const html=sourceHtml();
test('frameDayPath は前日・翌日へ広げられ、既定はその日の0〜24時',()=>{
 const day=Date.parse('2026-10-20T00:00:00+09:00'),obs={latitude:35.74,longitude:139.93,elevation:20},proj=()=>[0,0];
 const d=Al.frameDayPath('moon',obs,day,proj);assert.equal(d[0].at,day);assert.equal(d.at(-1).at,day+86400000);
 const w=Al.frameDayPath('moon',obs,day,proj,{startMs:day-6*3600000,endMs:day+30*3600000});assert.equal(w[0].at,day-6*3600000);assert.equal(w.at(-1).at,day+30*3600000);
});
test('図は見ている時刻の通り道を日境界へつなげ、画角内時間を現在のpanへ追従して予定へ渡す',()=>{
 assert.match(html,/fullPath\s*=\s*\[\.\.\.pathBefore,\s*\.\.\.path,\s*\.\.\.pathAfter\];/);
 assert.match(html,/frameDayCurrent\?runAt\(p\.at\):nearestPathRun\(fullPath,pathRuns,p\.at\)/);
 assert.match(html,/frameDayCurrent\|\|run&&p\.at>=fullPath\[run\[0\]\]\.at&&p\.at<=fullPath\[run\[1\]\]\.at/);
 assert.match(html,/guideAt\(run\)/);assert.match(html,/for \(const q of run \? fullPath\.slice\(run\[0\], run\[1\] \+ 1\) : path\)/);
 assert.match(html,/startMs: frameDay - 6 \* 3600000, endMs: frameDay \+ 30 \* 3600000/);
 assert.match(html,/times.hidden = !frame/);assert.match(html,/AstroNotesAlign\.framePassages\(passagePoints,frame,\{x:panX\/k,y:-panY\/k\}\)/);assert.match(html,/host._uiTime.frameSpans=spans/);
});
test('構図の図の操作で触っていない部品を動かさない（2026-10-20 ユーザー「なんで触ってないボタンがズレるの?」）',()=>{
 const c=fs.readFileSync(new URL('./astronotes-flair.css',import.meta.url),'utf8');
 assert.match(c,/#aimLook \.preview-figure-tools\{align-items:flex-end\}/);
assert.match(c,/#aimLook \.preview-center\{display:grid;/);
 assert.doesNotMatch(html,/\.aim-look-figure'\)\?\.after\(actions\)/);assert.doesNotMatch(html,/data-look-undo|data-body-actions/);
});
test('旧逆算（1点を解く）は切り替え1つで止め、処理は残す（2026-10-20 ユーザー「外してしまおう。戻しやすいように」）',()=>{
 assert.match(html,/const AIM_REVERSE_ENABLED = false;/);assert.match(html,/btn\.hidden = !\(AIM_REVERSE_ENABLED \|\| placeMode\)/);
 assert.match(html,/function aimReverseClear\(/,'逆算の処理は残す');
 assert.match(fs.readFileSync(new URL('./astronotes-flair.css',import.meta.url),'utf8'),/#aimLook \[data-look-pick\]\[hidden\]\{display:none!important\}/);
});
test('図は直接panでき、操作は図上の共通ツールバー。大気差は通常画面',()=>{
 // 2026-11-25 trial「対象に合わせる」釦（2026-12-05 本番採用）
 assert.match(html,/center\.setAttribute\('aria-label','対象がちょうどよく収まる大きさにする'\);center\.title='対象に合わせる'/);
 assert.match(html,/settings\.setAttribute\('aria-label','画角設定'\)/);
 assert.doesNotMatch(html,/expand\.setAttribute\('aria-label','全画面で表示'\)/);
 assert.doesNotMatch(html,/content\.append\(airTitle,airControls\)/);
 assert.match(html,/cv\.style\.touchAction = host\._full \? "none" : "pan-y"/);
 assert.match(html,/gesture\.suppressClick/);
});
test('天体の位置調整と逆算入口を撤去し、Undoと残像を出さない（2026-10-22 最新指示）',()=>{
 assert.match(html,/const AIM_PLACE_ENABLED = false;/);
 assert.match(html,/<div class="aim-shift" id="aimShift" hidden>/);
 assert.match(html,/if \(!AIM_PLACE_ENABLED\) return;/);
 assert.doesNotMatch(html,/_pickUndo|data-look-undo/);
 assert.doesNotMatch(html,/ctx\.arc\(place\[0\], place\[1\]/);
 const finish=html.slice(html.indexOf('if (host._pick && placeMode)'),html.indexOf('if (host._pick) {',html.indexOf('if (host._pick && placeMode)')));
 assert.match(finish,/placeFromGhost\(editing\.ghost\)/);
 assert.doesNotMatch(finish,/aimLineSheetOpen/);
});

test('塔の画角時刻は遠方の地平で切らず、山の従来の海面基準は保つ',()=>{
 const expr=html.match(/^\s+passagePoints = (.+);$/m)?.[1];assert(expr);
 const points=[{altitude:-1,radius:.2,x:10,y:20},{altitude:1,radius:.2,x:11,y:21}];
 const c=vm.createContext({framePoints:points,mountain:false,seaAngle:0});
 assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext(expr,c))),points);
 c.mountain=true;const mapped=vm.runInContext(expr,c);assert.equal(mapped[0].x,null);assert.equal(mapped[1].x,11);
});
