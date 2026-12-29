// src is the editing source. Delivery products retain classic scope/order and old asset URLs.
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,relative,sep} from 'node:path';
import {versionAssets,hashCsp,versionRating} from './release-html.mjs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {checkArchitecture} from './check-architecture.mjs';
import {checkModuleGraph} from './check-module-graph.mjs';
import {stripModuleSyntax} from './source-modules.mjs';
export const root=fileURLToPath(new URL('../',import.meta.url));
export function renderIndex({entry='src/index.html',directory=root,read=path=>readFileSync(path,'utf8')}={}){
 const base=resolve(directory),seen=[];
 function include(name,stack=[]){
  const target=resolve(base,name),rel=relative(base,target);
  if(!rel.startsWith('src'+sep)||rel.split(sep).includes('..'))throw Error('Source include outside src: '+name);
  if(stack.includes(target))throw Error('Circular source include: '+name);
  seen.push(rel.split(sep).join('/'));
  return (rel.endsWith('.js')?stripModuleSyntax(read(target)):read(target)).replace(/@@include:([^@]+)@@/g,(_,next)=>include(next,[...stack,target]));
 }
 return {html:include(entry),sources:seen};
}
export function checkClassicScripts(html,readExternal){
 const globalScripts=[];
 for(const [,attrs,body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)){
  const src=attrs.match(/\bsrc="([^"?]+)(?:\?[^"]*)?"/);
  const code=src?(readExternal?String(readExternal(src[1])):null):body;
  if(code?.trim()){new vm.Script(code);globalScripts.push(code);}
 }
 // Classic tags share one global lexical environment. Parsing each tag alone
 // misses a let/const/class collision with a different tag or external script.
 const combined=globalScripts.join('\n;\n');
 const bridges=[...new Set([...combined.matchAll(/\.defineLegacy\(["']([A-Za-z_$][\w$]*)["']/g)].map(m=>m[1]))];
 // Accessor-backed legacy names must never be shadowed by a later classic
 // declaration. Treat them as lexical declarations for the static guard.
 new vm.Script((bridges.length?'let '+bridges.join(',')+';\n':'')+combined);
}
// One generated bundle. The trial builder renders an overlaid bundle through the same function (read override).
export function renderGeneratedAsset(asset,{directory=root,read=path=>readFileSync(path,'utf8')}={}){
 if(!/^astronotes-[\w-]+\.js$/.test(asset.output))throw Error('Invalid generated asset output');
 const result=renderIndex({entry:asset.entry,directory,read}),data=[];
 if(asset.legacyAccessPolicy){
  // Old cached HTML can combine an old access object with a freshly fetched Explore.
  // Generate the compatibility method from the one canonical policy, never a hand copy.
  const context=vm.createContext({});vm.runInContext(readFileSync(resolve(directory,'astronotes-access.js'),'utf8'),context);
  const policy=context.AstroNotesAccess.canFrame.toString();
  result.html='(function(root){if(root.AstroNotesAccess&&!root.AstroNotesAccess.canFrame)root.AstroNotesAccess.canFrame='+policy+';})(globalThis);\n'+result.html;
 }
 if(asset.legacyShapeLoader){
  // Cached HTML can pair its old loader with a freshly fetched candidate bundle.
  // Include the one canonical loader: it preserves current flights or delegates
  // old city/tower flights while adding the newly split surface asset.
  result.html=read(resolve(directory,asset.legacyShapeLoader))+'\n'+result.html;
 }
 if(asset.dataFiles){
  // The bundle checks each data file it reads against the hash recorded here, and its own content version changes with the data.
  const files=Object.entries(asset.dataFiles).map(([name,path])=>[name,readFileSync(resolve(directory,path),'utf8')]),digest=v=>createHash('sha256').update(v).digest('hex');
  if(asset.searchRules){
   const slot="/* BUILD_SEARCH_RULES */''";if(result.html.split(slot).length!==2)throw Error('Search rules slot changed: '+asset.output);
   result.html=result.html.replace(slot,()=>JSON.stringify(searchRules(directory)));
  }
  if(result.html.split('/* BUILD_DATA_HASHES */{}').length!==2)throw Error('Data hash slot changed: '+asset.output);
  result.html=result.html.replace('/* BUILD_DATA_HASHES */{}',()=>JSON.stringify(Object.fromEntries(files.map(([name,text])=>[name,digest(text)]))))+'\n// data-release '+digest(files.map(([,text])=>text).join(''))+'\n';
  for(const [name,text] of files)if(asset.dataFiles[name]!=='data/'+name)data.push(['data/'+name,text]);
 }
 new vm.Script(result.html,{filename:asset.output});
 return {html:result.html,sources:result.sources,data};
}
// 検索の答えを決めるコードとデータの版。場所カード（data/candidate-places/）は、この版が同じ間だけ使う。
// 画面だけの部品（searchRules に無いもの）を直しても変わらない。ui.js と candidate-picker.js は、検索の部品を組み立てる区間と場所の数え方だけを数える。
export function searchRules(directory=root){
 const manifest=JSON.parse(readFileSync(resolve(directory,'src/source-manifest.json'),'utf8')),asset=manifest.generatedAssets.find(a=>a.searchRules);
 const hash=createHash('sha256'),{sources,data,wiring}=asset.searchRules;
 for(const name of sources)hash.update(name+'\n').update(name.endsWith('.inc')?renderIndex({entry:name,directory}).html:readFileSync(resolve(directory,name)));
 for(const name of data)hash.update(name+'\n').update(readFileSync(resolve(directory,asset.dataFiles[name])));
 for(const {path,sections} of wiring)for(const [from,to] of sections){
  const text=readFileSync(resolve(directory,path),'utf8');
  const a=text.indexOf(from),b=text.indexOf(to,a);if(a<0||b<0||text.indexOf(from,a+1)>=0)throw Error('Search wiring section changed: '+from);
  hash.update(text.slice(a,b));
 }
 return hash.digest('hex').slice(0,16);
}
// The target editor fills missing building names from this index, pinned to the current PLATEAU index.
export function withBuildingNames(html,directory=root){
 const names=resolve(directory,'data/building-shapes/osm-names.json');
 if(!existsSync(names))return html;
 const bytes=readFileSync(names),release=JSON.parse(bytes),digest=value=>createHash('sha256').update(value).digest('hex');
 if(release.format!=='AstroNotes OSM building name matches v1'||release.plateauIndexSha256!==digest(readFileSync(resolve(directory,'data/building-shapes/index.json')))){
  throw Error('Building names must be matched against the current PLATEAU index');
 }
 const title='<title>AstroNotes</title>';
 if(html.split(title).length!==2)throw Error('Index title boundary changed');
 return html.replace(title,()=>title+'\n<meta name="astronotes-osm-building-names" content="'+digest(bytes)+'">');
}
export function releaseProducts(directory=root){
 const manifest=JSON.parse(readFileSync(resolve(directory,'src/source-manifest.json'),'utf8')),products=new Map(),sources=[];
 const readSource=name=>readFileSync(resolve(directory,name),'utf8');
 checkArchitecture(manifest,name=>name.startsWith('src/')&&name.endsWith('.js')?stripModuleSyntax(readSource(name)):readSource(name));
 checkModuleGraph(manifest,readSource);
 for(const asset of manifest.generatedAssets){
  const result=renderGeneratedAsset(asset,{directory});
  for(const [name,text] of result.data)products.set(name,text);
  products.set(asset.output,result.html);sources.push(...result.sources);
 }
 const rendered=renderIndex({directory});sources.push(...rendered.sources);
 rendered.html=withBuildingNames(rendered.html,directory);
 const readAsset=name=>products.has(name)?products.get(name):readFileSync(resolve(directory,name));
 const versioned=versionAssets(rendered.html,readAsset),csp=hashCsp(versioned.html);
 checkClassicScripts(csp.html,readAsset);products.set('index.html',csp.html);
 products.set('app-version.txt',versioned.id+'\n');
 for(const name of ['sky-rating.html','connect.html'])products.set(name,versionRating(readFileSync(resolve(directory,name),'utf8'),readAsset));
 return {products,sources,hashes:csp.hashes};
}
export function releaseIndex(directory=root){const result=releaseProducts(directory);return {html:result.products.get('index.html'),sources:renderIndex({directory}).sources,hashes:result.hashes};}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const check=process.argv.includes('--check'),result=releaseProducts();
 // Validate every product before writing anything. Each replacement is atomic;
 // assets are written before the HTML that names their new content versions.
 for(const [name,content] of result.products){
  const target=resolve(root,name);
  if(check){if(readFileSync(target,'utf8')!==content)throw Error('Generated output is stale: '+name+' (run ./bump.sh, then python3 build-preview.py)');}
  else{const tmp=target+'.build-'+process.pid;writeFileSync(tmp,content);renameSync(tmp,target);}
 }
 console.log(`${check?'Verified':'Built'} ${result.products.size} delivery products; ${new Set(result.sources).size} source units; ${result.hashes.length} inline CSP hashes`);
}
