// 継ぎ足しを数える走査（test-reuse-ratchet.mjs が使う）。2026-12-07 ユーザー「継ぎ足しにならないようにルール作り」。
// 1) 共通化した式が持ち主の外に書かれた数、2) 名前を除いて同じ形の関数、3) ファイルの行数。
import {createRequire} from 'node:module';import {createHash} from 'node:crypto';import {readFileSync,readdirSync} from 'node:fs';
const require=createRequire(import.meta.url),acorn=require('./vendor/acorn.cjs');
const root=new URL('../',import.meta.url);
export const read=p=>readFileSync(new URL(p,root),'utf8');
const manifest=JSON.parse(read('src/source-manifest.json'));
const walk=dir=>readdirSync(new URL(dir,root),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(dir+e.name+'/'):[dir+e.name]);
const generated=new Set(manifest.generatedAssets.map(a=>a.output));
const inspected=manifest.generatedAssets.filter(a=>a.inspectOutput).map(a=>a.output);
// 古い画面を開いたままの端末のために凍結した互換資産。直さないので数えない（README）。
export const FROZEN=new Set(['astronotes-explore.js']);
const handWritten=readdirSync(root).filter(n=>/^astronotes-.*\.js$/.test(n)&&!generated.has(n)&&!FROZEN.has(n));
// 手で書く正本: src の .js/.inc と astronotes-*.js（生成物・凍結資産を除く）。
export const sourceFiles=()=>[...walk('src/').filter(p=>/\.(?:js|inc)$/.test(p)),...handWritten].sort();
// 構文として読める単位: .inc は単独で読めないので、連結した出力（inspectOutput）で読む。
export const parseUnits=()=>[...walk('src/').filter(p=>p.endsWith('.js')),...handWritten,...inspected].sort();

export const FORMULAS={
 angleDiff:{use:'AstroNotes.Geo.angleDiff(a, b)',re:/\+\s*540\s*\)\s*%\s*360/g},
 jstDayStart:{use:'AstroNotes.Jst.dayStart(ms)（日の通し番号なら AstroNotes.Jst.dayIndex(ms)）',re:/\+\s*(?:32400000|9\s*\*\s*3600000|JST_MS)\s*\)\s*\/\s*(?:86400000|864e5|DAY_MS)/g},
 jstDate:{use:'AstroNotes.Jst.date(ms)',re:/\+\s*(?:32400000|9\s*\*\s*3600000|JST_MS)\s*\)\s*\.toISOString\(\)\.slice\(\s*0\s*,\s*10\s*\)/g},
 mesh2:{use:'AstroNotes.Geo.mesh2(lat, lon)',re:/Math\.floor\(\s*\w+\s*\*\s*120\s*\)\s*,\s*\w+\s*=\s*Math\.floor\(\s*\w+\s*\*\s*80\s*\)/g},
 inBox:{use:'AstroNotes.Geo.inBox(point, box)',re:/\.longitude\s*>=\s*\w+\[0\]\s*&&\s*[\w.]*longitude\s*<=\s*\w+\[2\]/g},
 boxesOverlap:{use:'AstroNotes.Geo.boxesOverlap(a, b)',re:/(\w+)\[0\]\s*<=\s*(\w+)\[2\]\s*&&\s*\1\[2\]\s*>=\s*\2\[0\]/g},
 deniedMessage:{use:'AstroNotesAccess.deniedMessage(screen, signedIn)',re:/の利用が許可されていません/g},
 sha256Hex:{use:'AstroNotes.Digest.sha256Hex(bytes)',re:/crypto\.subtle\.digest\(\s*['"]SHA-256['"]/g},
};
const parse=text=>acorn.parse(text,{ecmaVersion:'latest',sourceType:/^\s*(?:import|export)\b/m.test(text)?'module':'script',allowReturnOutsideFunction:true,allowHashBang:true});
// 重なる日の計算本体（端末とサーバーで同じもの。tools/build-overlap-calculation.cjs。ここでは組み立て直後の root の index.html から抜く）は astronotes-core.js を読まずに単独で動く。
// そこへ入るライブラリと抜き出される関数の式は共通部品を呼べないので数えない。計算本体の中で揃えるのは計算本体側の仕事。
const bakedTexts=(await Promise.all(Object.entries(JSON.parse(read('tools/baked-policies.json'))).map(async([name,keys])=>{const m=await import(new URL('tools/'+name+'.mjs',root));return keys.map(k=>m[k].toString());}))).flat();
export function engineScope(){
 const {buildBundle,LIBRARIES}=require('./build-overlap-calculation.cjs');
 const files=new Set(LIBRARIES.flatMap(n=>{const a=manifest.generatedAssets.find(x=>x.output===n);if(!a)return [n];const dir=a.entry.replace(/[^/]+$/,'');return sourceFiles().filter(f=>f.startsWith(dir));}));
 const extraction=buildBundle(new URL('.',root).pathname,new URL('.',root).pathname).manifest.extraction,texts=[],ranges={};
 // 抜き出しは index.html の最上位と astronotes-myplaces.js の包みの直下から名前で行う（build-overlap-calculation.cjs と同じ範囲）。
 for(const unit of parseUnits()){if(files.has(unit)||unit==='astronotes-core.js')continue;const text=read(unit),ast=parse(text),inMyplaces=unit==='astronotes-myplaces.js';
  const names=new Set(extraction.filter(e=>e.source===(inMyplaces?'astronotes-myplaces.js':'index.html')).map(e=>e.name));
  for(const n of inMyplaces?ast.body.find(n=>n.expression?.callee?.type==='FunctionExpression').expression.callee.body.body:ast.body){const decl=n.type==='FunctionDeclaration'?[n.id?.name]:n.type==='VariableDeclaration'?n.declarations.map(d=>d.id.name):[];if(decl.some(x=>names.has(x))){texts.push(text.slice(n.start,n.end));(ranges[unit]||=[]).push([n.start,n.end]);}}}
 // 検査済みの方針関数（tools/baked-policies.json）も自己完結のまま配信物へ同じ文面で入るので同じ扱い。
 for(const f of bakedTexts){texts.push(f);for(const unit of parseUnits()){const i=read(unit).indexOf(f);if(i>=0)(ranges[unit]||=[]).push([i,i+f.length]);}}
 for(const n of LIBRARIES)files.add(n);
 return {files,texts,ranges};
}
export function scanFormulas(){
 const engine=engineScope(),out={};
 for(const [name,{re}] of Object.entries(FORMULAS)){out[name]={};for(const f of sourceFiles()){if(engine.files.has(f))continue;const text=read(f);
  const inside=[];for(const e of engine.texts){const i=text.indexOf(e);if(i>=0)inside.push([i,i+e.length]);}
  const n=[...text.matchAll(re)].filter(m=>!inside.some(([a,b])=>a<=m.index&&m.index<b)).length;if(n)out[name][f]=n;}}
 return out;
}

const SKIP=new Set(['start','end','loc','range','raw','type','id']);
// 識別子を出てきた順の番号に置き換えて比べる（名前だけ違う関数も同じ形とみなす）。UMD の包み（module.exports を含む関数）は除く。
// 計算本体（engineScope）の中どうしの重複は数えない（共通部品を呼べないため）。本体の外の関数を含む組だけを数える（本体の公開関数を外で書き写すのも止める）。
export function scanDuplicates(minNodes){
 const groups=new Map(),engine=engineScope();
 const outside=new Set();
 for(const file of parseUnits()){const whole=engine.files.has(file),inEngine=n=>whole||(engine.ranges[file]||[]).some(([a,b])=>a<=n.start&&n.end<=b);
  const text=read(file);const ast=parse(text);
  const visit=n=>{
   if(/Function/.test(n.type)&&!/module\.exports/.test(text.slice(n.start,n.end))){
    const ids=new Map();let size=0;
    const norm=x=>{if(Array.isArray(x))return '['+x.map(norm).join(',')+']';if(!x||typeof x!=='object')return JSON.stringify(x);size++;
     if(x.type==='Identifier'){if(!ids.has(x.name))ids.set(x.name,'v'+ids.size);return ids.get(x.name);}
     return x.type+'('+Object.keys(x).filter(k=>!SKIP.has(k)).map(k=>k+':'+norm(x[k])).join(';')+')';};
    const key=norm({params:n.params,body:n.body});
    if(size>=minNodes){const hash=createHash('sha256').update(key).digest('hex').slice(0,12);if(!groups.has(hash))groups.set(hash,[]);const place=file+':'+(text.slice(0,n.start).split('\n').length);groups.get(hash).push(place);if(!inEngine(n))outside.add(place);}
   }
   for(const v of Object.values(n)){if(Array.isArray(v)){for(const c of v)if(c&&typeof c.type==='string')visit(c);}else if(v&&typeof v.type==='string')visit(v);}
  };
  visit(ast);
 }
 // 本体の外が2つ以上の組は共通化する。外が1つで残りが本体の組（engineMirror）は、本体が自己完結のため残る写し（基準で管理）。
 return new Map([...groups].filter(([,places])=>places.length>1&&places.some(p=>outside.has(p))).map(([h,places])=>[h,Object.assign(places,{outside:places.filter(p=>outside.has(p)).length})]));
}

export function scanFileLines(){return Object.fromEntries(sourceFiles().map(f=>[f,read(f).split('\n').length]));}
