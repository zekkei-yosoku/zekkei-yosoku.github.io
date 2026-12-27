// 候補の「駅から直線で約…」に使う駅の一覧を、OverpassのJSON（OpenStreetMap、ODbL）から作る。
// 使い方: node tools/build-candidate-stations.mjs <Overpassの応答JSON> <西,南,東,北> [出力]
// 取得した時の問い合わせ: node["railway"~"^(station|halt)$"](南,西,北,東);out body;
import fs from 'node:fs';import path from 'node:path';
const [input,box,output=path.resolve(path.dirname(new URL(import.meta.url).pathname),'../data/candidate-stations.json')]=process.argv.slice(2);
const bbox=(box||'').split(',').map(Number);
if(!input||bbox.length!==4||!bbox.every(Number.isFinite)||bbox[0]>=bbox[2]||bbox[1]>=bbox[3]){console.error('usage: node tools/build-candidate-stations.mjs <overpass.json> <w,s,e,n> [out]');process.exit(2);}
const source=JSON.parse(fs.readFileSync(input,'utf8')),kept=[];
// 一般の人が使えない駅、遊園地の乗り物、ケーブルカーは「最寄り駅」にしない。
const usable=t=>t.name&&!['no','private'].includes(t.access)&&!['tourism','training'].includes(t.usage)&&!['funicular','miniature'].includes(t.station)&&t.funicular!=='yes'&&!t.disused&&!t.abandoned;
for(const e of source.elements||[]){
 const t=e.tags||{};if(e.type!=='node'||!usable(t)||![e.lat,e.lon].every(Number.isFinite))continue;
 if(e.lon<bbox[0]||e.lat<bbox[1]||e.lon>bbox[2]||e.lat>bbox[3])continue;
 // 同じ名前の駅が路線ごとに並ぶ。300m以内は1つにする。
 if(kept.some(k=>k[2]===t.name&&Math.hypot(k[0]-e.lat,(k[1]-e.lon)*Math.cos(e.lat*Math.PI/180))*111195<300))continue;
 kept.push([Number(e.lat.toFixed(5)),Number(e.lon.toFixed(5)),t.name]);
}
if(kept.length<100)throw Error('駅が少なすぎます: '+kept.length);
kept.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
const head={version:1,source:'© OpenStreetMap contributors (ODbL)',sourceUrl:'https://www.openstreetmap.org/copyright',dataDate:source.osm3s?.timestamp_osm_base||null,bbox};
fs.writeFileSync(output,JSON.stringify(head).slice(0,-1)+',"stations":[\n'+kept.map(k=>JSON.stringify(k)).join(',\n')+'\n]}\n');
console.log('駅 '+kept.length+'件 → '+output);
