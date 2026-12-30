// つなぐAIの許可画面と、その説明（2026-12-30）。動きは tools/test-ai-connect.cjs が実ブラウザで見る。
import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const html=read('connect.html'),js=read('connect.js'),privacy=read('privacy.html'),app=read('src/index.html');
test('許可画面は外の資産を読まず、つながる先はAPIだけ。依頼番号を外へ漏らさない',()=>{
 const csp=/Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
 assert.match(csp,/script-src 'self';/);assert.match(csp,/connect-src https:\/\/zekkei-api\.okayu-sorami\.workers\.dev http:\/\/localhost:8787;/);assert.match(csp,/form-action 'none'/);
 assert.match(html,/name="referrer" content="no-referrer"/);assert.match(html,/name="robots" content="noindex"/);
 for(const[,u]of html.matchAll(/(?:src|href)="([^"]+)"/g))assert(!/^https?:/.test(u),u);
 assert.match(js,/history\.replaceState\(null,'',location\.pathname\)/);assert.doesNotMatch(js,/innerHTML|location\.search|URLSearchParams/);
});
test('初めの選択は撮影候補だけ。枠の中では許可させず、戻り先は窓口だけ',()=>{
 assert.match(html,/value="candidates" checked/);assert.doesNotMatch(html,/value="personal" checked/);
 assert.match(js,/window\.top!==window\.self/);assert.match(js,/to\.origin!==GATEWAY\|\|to\.pathname!=='\/connect\/finish'/);
});
test('画面とポリシーは、渡す項目・渡さない項目・解除・取り消せないことを同じ内容で書く',()=>{
 for(const t of[html,privacy])for(const w of['お気に入り','登録した建物','線や範囲の撮影場所','正確な位置','予定','写真','メモの本文','対象を登録'])assert(t.includes(w),w);
 for(const w of['Claude','Claude Code','Muse','Anthropic, PBC','Meta Platforms, Inc.'])assert(privacy.includes(w),w);assert.doesNotMatch(html+js+privacy+app,/astronotes-muse-/,'MuseのIDを公開の画面へ書かない');assert(privacy.includes('発行した本人のアカウントでだけ許可できます')&&app.includes('このアカウントでだけ許可できます'));
 assert.match(js,/渡した情報は取り消せません/);assert.match(privacy,/取り消すことはできません/);
 assert.match(html,/privacy\.html#ai/);assert.match(privacy,/<h3 id="ai">/);assert.match(privacy,/Workers KV/);assert.match(privacy,/35日間使われなかった許可は、その後の定期的な処理で消去/);
 assert.match(app,/id="accountAiNav" hidden/);assert(app.includes('つないだAIの接続も切れます'));
 assert.equal(read('experiments/moon-map/src/index.html').includes('data-account-view="ai"'),true,'試用版の写しにも同じ欄');
});
