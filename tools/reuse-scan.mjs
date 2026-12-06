// 継ぎ足しを数える走査（test-reuse-ratchet.mjs が使う）。2026-12-07 ユーザー「継ぎ足しにならないようにルール作り」。
// 1) 共通化した式が持ち主の外に書かれた数、2) 名前を除いて同じ形の関数、3) ファイルの行数。
import {createRequire} from 'node:module';import {createHash} from 'node:crypto';import {readFileSync,readdirSync} from 'node:fs';
const acorn=createRequire(import.meta.url)('./vendor/acorn.cjs');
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
 jstDayStart:{use:'AstroNotes.Jst.dayStart(ms)',re:/\+\s*(?:32400000|9\s*\*\s*3600000|JST_MS)\s*\)\s*\/\s*(?:86400000|864e5|DAY_MS)/g},
 jstDate:{use:'AstroNotes.Jst.date(ms)',re:/\+\s*(?:32400000|9\s*\*\s*3600000|JST_MS)\s*\)\s*\.toISOString\(\)\.slice\(\s*0\s*,\s*10\s*\)/g},
 mesh2:{use:'AstroNotes.Geo.mesh2(lat, lon)',re:/Math\.floor\(\s*\w+\s*\*\s*120\s*\)\s*,\s*\w+\s*=\s*Math\.floor\(\s*\w+\s*\*\s*80\s*\)/g},
 inBox:{use:'AstroNotes.Geo.inBox(point, box)',re:/\.longitude\s*>=\s*\w+\[0\]\s*&&\s*[\w.]*longitude\s*<=\s*\w+\[2\]/g},
 boxesOverlap:{use:'AstroNotes.Geo.boxesOverlap(a, b)',re:/(\w+)\[0\]\s*<=\s*(\w+)\[2\]\s*&&\s*\1\[2\]\s*>=\s*\2\[0\]/g},
 deniedMessage:{use:'AstroNotesAccess.deniedMessage(screen, signedIn)',re:/の利用が許可されていません/g},
};
export function scanFormulas(){
 const out={};for(const [name,{re}] of Object.entries(FORMULAS)){out[name]={};for(const f of sourceFiles()){const n=(read(f).match(re)||[]).length;if(n)out[name][f]=n;}}
 return out;
}

const SKIP=new Set(['start','end','loc','range','raw','type','id']);
// 識別子を出てきた順の番号に置き換えて比べる（名前だけ違う関数も同じ形とみなす）。UMD の包み（module.exports を含む関数）は除く。
export function scanDuplicates(minNodes){
 const groups=new Map();
 for(const file of parseUnits()){
  const text=read(file);const ast=acorn.parse(text,{ecmaVersion:'latest',sourceType:/^\s*(?:import|export)\b/m.test(text)?'module':'script',allowReturnOutsideFunction:true,allowHashBang:true});
  const visit=n=>{
   if(/Function/.test(n.type)&&!/module\.exports/.test(text.slice(n.start,n.end))){
    const ids=new Map();let size=0;
    const norm=x=>{if(Array.isArray(x))return '['+x.map(norm).join(',')+']';if(!x||typeof x!=='object')return JSON.stringify(x);size++;
     if(x.type==='Identifier'){if(!ids.has(x.name))ids.set(x.name,'v'+ids.size);return ids.get(x.name);}
     return x.type+'('+Object.keys(x).filter(k=>!SKIP.has(k)).map(k=>k+':'+norm(x[k])).join(';')+')';};
    const key=norm({params:n.params,body:n.body});
    if(size>=minNodes){const hash=createHash('sha256').update(key).digest('hex').slice(0,12);if(!groups.has(hash))groups.set(hash,[]);groups.get(hash).push(file+':'+(text.slice(0,n.start).split('\n').length));}
   }
   for(const v of Object.values(n)){if(Array.isArray(v)){for(const c of v)if(c&&typeof c.type==='string')visit(c);}else if(v&&typeof v.type==='string')visit(v);}
  };
  visit(ast);
 }
 return new Map([...groups].filter(([,places])=>places.length>1));
}

export function scanFileLines(){return Object.fromEntries(sourceFiles().map(f=>[f,read(f).split('\n').length]));}
