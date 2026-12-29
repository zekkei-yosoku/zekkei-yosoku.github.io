import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {versionAssets,versionRating} from './tools/release-html.mjs';
const root=new URL('./',import.meta.url),path=new URL('index.html',root);
const {html,id,scripts}=versionAssets(readFileSync(path,'utf8'),name=>readFileSync(new URL(name,root)));
writeFileSync(path,html);console.log(`HTML ${id}; ${scripts.length} parallel critical scripts; content-versioned assets`);
// 本体とは別に読むページ（写真の評価 2026-10-28、AIの許可 2026-12-30）。読む資産の内容版だけを付け直す
for(const name of ['sky-rating.html','connect.html']){
 const page=new URL(name,root);
 if(existsSync(page))writeFileSync(page,versionRating(readFileSync(page,'utf8'),name=>readFileSync(new URL(name,root))));
}
