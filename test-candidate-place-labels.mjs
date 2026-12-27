import './astronotes-core.js'; // 候補探索の部品はブラウザと同じく core（globalThis.AstroNotes）を先に読む
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),L=require('./src/features/candidates/place-labels.js'),addresses=require('./data/candidate-label-addresses.json'),facilities=require('./data/candidate-label-facilities.json');
const ring=[[139,35],[139.01,35],[139.01,35.01],[139,35.01],[139,35]],hole=[[139.004,35.004],[139.006,35.004],[139.006,35.006],[139.004,35.006],[139.004,35.004]],p={latitude:35.002,longitude:139.002},feature={id:'test-area',name:'Test park',bbox:[139,35,139.01,35.01],polygons:[[ring,hole]]};
const layer=(kind='osm-named-areas',features=[feature])=>({version:1,kind,coverageBboxes:[[139,35,139.02,35.02]],features});
test('labels require containing areas, never the nearest polygon or point',()=>{assert.equal(L.resolve(layer(),p,'osm-named-areas').status,'matched');assert.equal(L.resolve(layer(),{latitude:35.015,longitude:139.015},'osm-named-areas').status,'no-area-match');assert.equal(L.resolve(layer(),{latitude:35.005,longitude:139.005},'osm-named-areas').status,'no-area-match');assert.equal(L.resolve(layer(),{latitude:36,longitude:140},'osm-named-areas').status,'outside-coverage');});
test('holes and multipart islands are respected independently of winding',()=>{const reversed={...feature,polygons:feature.polygons.map(poly=>poly.map(r=>r.slice().reverse()))},second=ring.map(([x,y])=>[x+.01,y+.01]),data=layer('osm-named-areas',[{...reversed,polygons:[...reversed.polygons,[second]],bbox:[139,35,139.02,35.02]}]);assert.equal(L.resolve(data,p,'osm-named-areas').status,'matched');assert.equal(L.resolve(data,{latitude:35.005,longitude:139.005},'osm-named-areas').status,'no-area-match');assert.equal(L.resolve(data,{latitude:35.015,longitude:139.015},'osm-named-areas').status,'matched');});
test('metric boundary and overlapping census areas stay unknown',()=>{assert.equal(L.resolve(layer('census-town-areas'),{latitude:35.002,longitude:139.000001},'census-town-areas').status,'boundary');const data=layer('census-town-areas',[feature,{...feature,id:'other',name:'Other town'}]);assert.equal(L.resolve(data,p,'census-town-areas').status,'ambiguous');});
test('invalid, missing, mismatched kind and version data cannot invent names',()=>{const d=layer();assert.equal(L.resolve(d,p,'osm-named-areas').status,'matched');assert.equal(L.resolve(d,p,'census-town-areas').status,'unavailable');for(const bad of [null,{...layer(),version:2},{...layer(),features:[{...feature,polygons:[[[139,35],[139.1,35],[139.1,35.1]]]}]}])assert.equal(L.resolve(bad,p,'osm-named-areas').status,'unavailable');});
test('enrichment leaves coordinates, event and visibility evidence unchanged and never mutates cache rows',()=>{const row={place:{name:'Coordinate candidate',...p,elevation:12.4},event:{at:12345},modelEvidence:{kind:'terrain-and-building-model-los',scope:'observer-to-target'},recommend:true},before=structuredClone(row),result=L.enrich(row,{facilities:layer()});assert.deepEqual(row,before);assert.notEqual(result.place,row.place);for(const key of ['latitude','longitude','elevation'])assert.equal(result.place[key],row.place[key]);assert.equal(result.event,row.event);assert.equal(result.modelEvidence,row.modelEvidence);assert.equal(result.recommend,true);assert.equal(result.labels.address.status,'unavailable');assert.equal(result.labels.facility.status,'matched');const failed=L.enrich(row);assert.equal(failed.place.name,row.place.name);assert.equal(failed.labels.facility.status,'unavailable');});
test('river evidence names a generic walk and preserves an existing place name',()=>{
 const row={place:{name:'河川沿いの歩道',...p},placeKind:'riverbank',sourceEvidence:{riverName:' 新中川 '}};
 const titled=L.enrich(row);assert.equal(titled.place.name,'新中川沿いの歩道');assert.equal(titled.place.riverName,'新中川');
 assert.equal(titled.place.subtitle,'');assert.equal(titled.labels.coordinate,'35.00200, 139.00200');
 assert.equal(row.place.name,'河川沿いの歩道');
 const named=L.enrich({...row,place:{...row.place,name:'固有の遊歩道'}});
 assert.equal(named.place.name,'固有の遊歩道');assert.equal(named.place.riverName,'新中川');
 assert.equal(L.enrich({...row,sourceEvidence:{}}).place.name,row.place.name);
 assert.equal(L.enrich({...row,placeKind:'park'}).place.riverName,undefined);
});
test('ward lookup uses only overlapping verified shards and requires a single town',()=>{
 const index=require('./data/candidate-towns/index.json');
 const bank={latitude:35.73521881818182,longitude:139.8707811818182};
 const files=L.townFiles(index,bank);assert(files.some(f=>f.file==='13122.json'));assert(files.length<6);
 const fs=require('node:fs'),crypto=require('node:crypto');
 const layers=files.map(f=>{
  const bytes=fs.readFileSync(new URL('./data/candidate-towns/'+f.file,import.meta.url));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),f.sha256);
  return JSON.parse(bytes);
 });
 assert.deepEqual(L.townAddress(layers,bank)?.names,['東京都葛飾区奥戸九丁目']);
 assert.equal(L.townAddress([...layers,null],bank),null);
 assert.equal(L.townAddress([layer('census-town-areas'),layer('census-town-areas',[{...feature,name:'Conflicting name'}])],p),null);
 assert.equal(L.townAddress([layer('census-town-areas')],{latitude:35.002,longitude:139.000001}),null);
 assert.deepEqual(L.townFiles(index,{latitude:34,longitude:135}),[]);
});
test('actual source area resolves Skytree town and excludes a service district as a facility',()=>{const p={latitude:35.710063,longitude:139.8107},a=L.resolve(addresses,p,'census-town-areas'),f=L.resolve(facilities,p,'osm-named-areas');assert.deepEqual(a.names,['東京都墨田区押上一丁目']);assert(f.names.includes('東京スカイツリー'));assert(!f.names.some(n=>n.includes('熱供給')));assert.equal(addresses.year,2020);assert.equal(addresses.license,'CC BY 4.0');assert.equal(facilities.license,'ODbL 1.0');});
test('actual named park is resolved by its area while an ordinary candidate remains facility-unknown',()=>{const park=L.resolve(facilities,{latitude:35.68284939,longitude:139.72799657},'osm-named-areas');assert(park.names.includes('四谷見附公園'));assert(park.sourceIds.includes('way/556414550'));const street=L.resolve(facilities,{latitude:35.71165,longitude:139.81237},'osm-named-areas');assert.equal(street.status,'no-area-match');assert.deepEqual(L.resolve(addresses,{latitude:35.71165,longitude:139.81237},'census-town-areas').names,['東京都墨田区押上二丁目']);});
test('independent data layers have traceable geometry, limited coverage and no contact or access promises',()=>{for(const d of [addresses,facilities]){assert.equal(d.coverageBboxes.length,2);assert(d.sourceUrl.startsWith('https:'));assert(d.features.length);for(const f of d.features){assert(f.name.trim());assert(!('opening_hours' in (f.tags||{})));assert(!('phone' in (f.tags||{})));assert(!('access' in (f.tags||{})));}}assert(addresses.sources.every(s=>/^[a-f0-9]{64}$/.test(s.sha256)));assert(/^[a-f0-9]{64}$/.test(facilities.sourceSha256));assert.equal(facilities.skipped.length,0);});
test('builder preserves a relation hole despite a same-named outer way and quarantines crossed geometry',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'astronotes-label-fixture-')),out=path.join(dir,'out');
 const outer=[[139.8,35.709],[139.81,35.709],[139.81,35.715],[139.8,35.715],[139.8,35.709]],inner=[[139.803,35.711],[139.805,35.711],[139.805,35.713],[139.803,35.713],[139.803,35.711]],geom=r=>r.map(([lon,lat])=>({lon,lat}));
 try{
  for(const code of ['13101','13103','13104','13106','13107'])fs.writeFileSync(path.join(dir,code+'.topojson'),JSON.stringify({arcs:[[outer[0],outer[1],outer[1],...outer.slice(2)]],objects:{town:{geometries:[{type:'Polygon',arcs:[[0]],properties:{KEY_CODE:code+'001',PREF_NAME:'Fixture ',CITY_NAME:code,S_NAME:' town'}}]}}}));
  fs.writeFileSync(path.join(dir,'facilities-query.overpass'),'synthetic fixture, no API call');
  fs.writeFileSync(path.join(dir,'facilities-osm.json'),JSON.stringify({osm3s:{timestamp_osm_base:'2026-11-04T00:00:00Z'},elements:[{type:'way',id:1,tags:{name:'Same Park',leisure:'park'},geometry:geom(outer)},{type:'relation',id:2,tags:{name:'Same Park',type:'multipolygon',leisure:'park'},members:[{type:'way',ref:1,role:'outer',geometry:geom(outer)},{type:'way',ref:3,role:'inner',geometry:geom(inner)}]},{type:'way',id:3,tags:{name:'Inner Garden',leisure:'garden'},geometry:geom(inner)},{type:'way',id:4,tags:{name:'Crossed Park',leisure:'park'},geometry:geom([outer[0],outer[2],outer[1],outer[3],outer[0]])}]}));
  execFileSync('python3',[new URL('./tools/build-candidate-place-labels.py',import.meta.url).pathname,'--source-dir',dir,'--output-dir',out]);
  const data=JSON.parse(fs.readFileSync(path.join(out,'candidate-label-facilities.json'))),towns=JSON.parse(fs.readFileSync(path.join(out,'candidate-label-addresses.json')));
  assert(!data.features.some(f=>f.id==='way/1'));assert(data.skipped.some(f=>f.id==='way/4'));assert.deepEqual(L.resolve(data,{latitude:35.712,longitude:139.804},'osm-named-areas').names,['Inner Garden']);assert.deepEqual(L.resolve(data,{latitude:35.710,longitude:139.801},'osm-named-areas').names,['Same Park']);assert.equal(towns.features[0].polygons[0][0].length,outer.length);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('a nameless place takes the town; a real name and an unknown town stay as they are',()=>{
 for(const [name,address,want] of [['公園の園路','神奈川県川崎市宮前区鷺沼四丁目','鷺沼の公園'],['公園の園路','東京都墨田区両国一丁目','両国の公園'],['歩行広場','千葉県市川市国府台三丁目','国府台の広場'],
  ['河川沿いの歩道','東京都大田区多摩川二丁目','多摩川の河川沿いの歩道'],['公園の園路','千葉県印旛郡酒々井町上岩橋','上岩橋の公園'],['公園の園路','','公園の園路'],['公園の園路','千葉県市川市','公園の園路'],['里見公園','千葉県市川市国府台三丁目','里見公園']])
  assert.equal(L.townTitle(name,address),want);
});
