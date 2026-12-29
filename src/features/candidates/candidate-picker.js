// Trial-only candidate presentation. A row keeps its evidence and selection handler.
(()=>{
'use strict';
const names={viewpoint:'展望地点',park:'公園',plaza:'広場',riverbank:'河川敷',garden:'庭園',facility:'その他の施設',road:'道路・歩道',unknown:'種類未確認'};
const photoOrder={normal:0,conditional:1,unfavorable:2,unknown:3};
// 2026-11-13 ユーザーの選択: おすすめ順は構図の良さで並べる。見える部分の割合、周りの地面より高いこと（20mで満点）、背景のすっきり
// （対象の横の空に他のビルが出ていない方位の割合）。2026-11-14 ユーザー「月との比率はいらないよ」: 天体の大きさの比は使わない。
function compositionScore(row){
 // A surveyed place (調査で確認) is the best there is: it was looked up as seeing the target.
 if(row.quality?.surveyed)return 1;
 const c=row.quality?.composition;if(!c)return null;const parts=[];
 if(Number.isFinite(c.visibleFraction))parts.push(c.visibleFraction);
 if(Number.isFinite(c.heightGainM))parts.push(Math.max(0,Math.min(1,c.heightGainM/20)));
 if(Number.isFinite(c.cleanSky))parts.push(c.cleanSky);
 return parts.length?parts.reduce((a,b)=>a+b,0)/parts.length:null;
}
// The same in words under the row: what shows, how high the place stands, the sky beside it.
// A mountain's own slope counts as hiding it in visibleFraction (Mt Fuji: always 1-2%), so its share is not shown.
function compositionText(row,ofMountain){
 const c=row.quality?.composition;if(!c)return '';const out=[];
 if(!ofMountain&&Number.isFinite(c.visibleFraction))out.push('見える部分'+Math.round(c.visibleFraction*100)+'%');
 if(Number.isFinite(c.heightGainM)&&c.heightGainM>=3)out.push('周りより'+Math.round(c.heightGainM)+'m高い');
 if(Number.isFinite(c.cleanSky))out.push(c.cleanSky>=.75?'背景すっきり':c.cleanSky<=.35?'横に他のビル':'');
 return out.filter(Boolean).join(' ・ ');
}
const preferred=new Set(['viewpoint','park','plaza','riverbank']);
function kinds(row,facilities){
 const result=new Set(),declared=Array.isArray(row.placeKind)?row.placeKind:[row.placeKind];
 for(const type of declared)if(Object.hasOwn(names,type)&&type!=='unknown')result.add(type);
 const p=positionPlace(row),same=p?.latitude===row.place?.latitude&&p?.longitude===row.place?.longitude;
 const ids=same&&row.labels?.facility?.status==='matched'?row.labels.facility.sourceIds:globalThis.AstroNotesCandidateLabels?.resolve(facilities,p,'osm-named-areas')?.sourceIds;
 for(const f of facilities?.features||[]){if(!ids?.includes(f.id))continue;const t=f.tags||{};
  result.add(t.tourism==='viewpoint'?'viewpoint':t.leisure==='park'?'park':t.place==='square'?'plaza':t.leisure==='garden'?'garden':'facility');
 }
 // A source ID alone is not proof that a newly generated park is a road.
 if(!result.size&&row.assumedObserver?.sourceId&&row.modelEvidence?.kind==='terrain-and-building-model-los')result.add('road');
 if(!result.size){const context=ports.placeContext?.peek(positionPlace(row));for(const kind of context?.kinds||[context?.kind])if(kind&&kind!=='unknown'&&Object.hasOwn(names,kind))result.add(kind);}
 return result.size?[...result].sort((a,b)=>Object.keys(names).indexOf(a)-Object.keys(names).indexOf(b)):['unknown'];
}
function accepts(row,time,kind,types,events){return (kind==='all'||types.includes(kind))&&(time==='all'||Number.isFinite(row.event?.at)&&!!events?.some(e=>e.kind===time&&Math.abs(row.event.at-e.at)<=3600000));}
const placePriority=types=>types.some(t=>preferred.has(t))?0:types.some(t=>t==='garden'||t==='facility')?1:types.includes('road')?2:3;
function rankCompare(a,b){
 const ranks=r=>Array.isArray(r.rank)?r.rank:[r.rank],aa=ranks(a),bb=ranks(b);
 for(let i=0;i<Math.max(aa.length,bb.length);i++){const x=Number.isFinite(aa[i])?aa[i]:Infinity,y=Number.isFinite(bb[i])?bb[i]:Infinity;if(x!==y)return x<y?-1:1;}return 0;
}
function candidateKey(row){
 const p=positionPlace(row)||{},o=row.assumedObserver||{};
 // Preserve height and exact time: different decks or different opportunities do not merge.
 return JSON.stringify([p.latitude,p.longitude,p.surfaceId??row.surfaceId??null,p.groundManualM??p.elevation??o.elevation??null,p.standAglM??p.eyeHeightAGL??o.eyeM??null,p.stand??null,row.event?.at,row.event?.partId??null,row.event?.matchMode??null]);
}
// How far one looks up at the target from the place (deg); unknown last.
// 対象までの距離と、撮影地点から見た対象の方角。計算と方角名は画面側の共通部品（configure の towards）を使う。
const towards=(row,plan)=>{const p=positionPlace(row),t=plan?.target;return p&&t&&[p.latitude,p.longitude,t.latitude,t.longitude].every(Number.isFinite)?ports.towards?.(p,t)||null:null;};
const distanceText=km=>km<.995?Math.round(km*100)*10+'m':km<9.95?km.toFixed(1)+'km':Math.round(km)+'km';
const angleOf=row=>Number.isFinite(row.quality?.targetAngleDeg)?row.quality.targetAngleDeg:Infinity;
function compare(a,b,sort='recommended'){
 let primary=0;
 if(sort==='recommended'){
  // 2026-11-11 ユーザー「高いのも出て欲しい時はある」「他と混ぜて並べる」: views looking up steeply are no longer put last.
  const sa=compositionScore(a.row),sb=compositionScore(b.row),bucket=v=>v===null?-1:Math.round(v*20);
  primary=(photoOrder[a.row.quality?.photographyClass]??3)-(photoOrder[b.row.quality?.photographyClass]??3)
   ||bucket(sb)-bucket(sa)||placePriority(a.types)-placePriority(b.types)||rankCompare(a.row,b.row);
 }else{
  const key=sort.replace(/-desc$/,''),direction=sort.endsWith('-desc')?-1:1;
  primary=direction*(key==='name'?String(a.row.place?.name||'').localeCompare(String(b.row.place?.name||''),'ja',{numeric:true}):key==='kind'?Object.keys(names).indexOf(a.types[0])-Object.keys(names).indexOf(b.types[0]):key==='angle'?angleOf(a.row)-angleOf(b.row):key==='distance'?(a.km??0)-(b.km??0)
   :a.row.event.at-b.row.event.at);
 }
 return primary||(a.row.event.at-b.row.event.at)||String(a.id||'').localeCompare(String(b.id||''))||a.index-b.index;
}
function mergeEntries(entries,sort){
 const unique=new Map();
 for(const e of entries){const key=candidateKey(e.row),previous=unique.get(key);
  // Merge only identical (p,t,h). Use one existing row; never combine evidence into a stronger claim.
  if(!previous||(previous.show===false&&e.show!==false)||(previous.show===false)===(e.show===false)&&compare(e,previous,'recommended')<0)unique.set(key,e);
 }
 // 2026-11-12 実機: 同じ公園や川沿いで30m隣の点が、同じ名前・同じ分・同じ種類のまま2行ずつ並び、見分けがつかなかった。
 // 2026-11-14 ユーザー「同じような地点が複数出てたり」「エリア化から」: 計測（太陽×東京スカイツリー 11/20）で107行が
 // 300m以内のまとまり9つだった。隣の点は重なる時刻が数秒〜数分ずれるだけで、同じ公園の中を歩けば時刻は続けて移る。
 // おすすめ順が上の行をエリアの中心にし、同じ種類で、中心からAREA_M以内・立つ高さの差AREA_RISE_M以内、時刻がエリアの時刻の幅から
 // AREA_MS以内の行をそのエリアにまとめる。名前は見ず、種類は1つでも同じならよい（同じ岸の「河川沿いの歩道」と、公園の名前で公園・河川敷の
 // 両方が付く行が並んでいた）。高さの差はAREA_RISE_Mまで（同じ公園の斜面で5m強違う隣の点が分かれた。展望台の床と地上は
 // これより離れる）。AREA_MSは1時間（対象のすぐ近くでは、70m隣の点の時刻が25分ずれて別の行になった。朝と夕方は何時間も
 // 離れる）。時刻が続かない朝と夕方、別の高さ、別の種類は別のエリア。
 // エリアで出す行（代表）は、対象が一番下まで見える立ち位置（ユーザー「土手の上を候補に出せばいいのに土手の下とかを候補に
 // 出して」）: 隠れる高さがAREA_SEES_M以上低い行があればそちらを代表にし、差がなければおすすめ順が上の行。代表は自分の根拠
 // だけを持ち、エリアは立つ位置の数と時刻の幅だけを持つ。調査済みの地点（quality.surveyed）は、名前と立つ高さを調べてあるので、
 // 同じ場所の探索で見つけた行と種類が違ってもまとめ、代表にする（ユーザー「重複しないような何かを考えて」）。
 // The height one stands at: the ground and the floor above it (a deck's floor and the ground below it are two areas).
 const standM=e=>{const p=positionPlace(e.row)||{},g=p.groundManualM??p.elevation,up=p.standAglM??p.eyeHeightAGL??1.5;return (Number.isFinite(g)?g:0)+(Number.isFinite(up)?up:0);};
 // How high up the target is hidden from the place (m); nothing hidden is the best there is.
 const hiddenM=e=>Number.isFinite(e.row.quality?.hiddenBelow?.m)?e.row.quality.hiddenBelow.m:-Infinity,nearTrees=e=>!!e.row.quality?.upperTower?.nearTrees;
 // 2026-12-27 ユーザー「展望スペースあって木がない場所あるじゃ」: 同じ公園の中では、すぐ前に木の無い立ち位置を代表にする。
 const sees=(a,b)=>surveyed(a)!==surveyed(b)?(surveyed(a)?a:b):nearTrees(a)!==nearTrees(b)?(nearTrees(b)?a:b):hiddenM(a)<hiddenM(b)-AREA_SEES_M?a:b;
 const kept=[],timeOf=e=>Number.isFinite(e.row.event?.at)?e.row.event.at:null,spot=e=>{const p=positionPlace(e.row);return p?.latitude+','+p?.longitude;};
 const surveyed=e=>!!e.row.quality?.surveyed;
 const sameRun=(a,b)=>{
  const x=a.row.spatialWindow,y=b.row.spatialWindow;if(!x&&!y)return true;
  const source=e=>e.row.place.sourcePlaceId??e.row.place.id,eye=e=>e.row.assumedObserver?.eyeM??e.row.place.standAglM??e.row.place.eyeHeightAGL;
  return !!x&&!!y&&x.id===y.id&&source(a)===source(b)&&eye(a)===eye(b);
 };
 const sameBank=(a,b)=>{
  const x=a.row.sourceEvidence?.riverBank,y=b.row.sourceEvidence?.riverBank;if(!x||!y||x.river!==y.river)return true;
  const p=positionPlace(a.row),q=positionPlace(b.row),side=(p,axis)=>(axis[1][0]-axis[0][0])*(p.latitude-axis[0][1])-(axis[1][1]-axis[0][1])*(p.longitude-axis[0][0]);
  return x.axis&&y.axis?[x.axis,y.axis].every(axis=>side(p,axis)*side(q,axis)>=0):x.side===y.side;
 };
 const near=(k,e)=>sameRun(k.e,e)&&sameBank(k.e,e)&&(surveyed(k.e)||surveyed(e)||k.e.types.some(t=>e.types.includes(t)))&&metres(positionPlace(k.e.row),positionPlace(e.row))<=AREA_M
  &&!(Math.abs(standM(k.e)-standM(e))>AREA_RISE_M);
 const touches=(k,from,to)=>k.fromAt===null?from===null:from!==null&&from<=k.toAt+AREA_MS&&to>=k.fromAt-AREA_MS;
 for(const e of [...unique.values()].sort((a,b)=>(a.show===false)-(b.show===false)||compare(a,b,'recommended'))){
  const at=timeOf(e),home=kept.find(k=>near(k,e)&&touches(k,at,at));
  if(!home){kept.push({e,best:e,members:[e],spots:new Set([spot(e)]),fromAt:at,toAt:at});continue;}
  // A row the filters hide does not widen what the shown representative says.
  if((home.e.show===false)!==(e.show===false))continue;
  home.members.push(e);home.spots.add(spot(e));home.best=sees(e,home.best);if(at!==null){home.fromAt=Math.min(home.fromAt,at);home.toAt=Math.max(home.toAt,at);}
 }
 // Areas whose times have grown to meet join the better-ranked one (kept is in recommended order).
 for(let again=true;again;){again=false;
  for(let i=0;i<kept.length&&!again;i++)for(let j=i+1;j<kept.length;j++){const a=kept[i],b=kept[j];
   if((a.e.show===false)!==(b.e.show===false)||!near(a,b.e)||!touches(a,b.fromAt,b.toAt))continue;
   a.members.push(...b.members);for(const p of b.spots)a.spots.add(p);a.best=sees(b.best,a.best);if(b.fromAt!==null){a.fromAt=Math.min(a.fromAt,b.fromAt);a.toAt=Math.max(a.toAt,b.toAt);}kept.splice(j,1);again=true;break;}
 }
 for(const k of kept){areas.set(k.best,{count:k.spots.size,fromAt:k.fromAt,toAt:k.toAt});areaMembers.set(k.best,k.members);}
 return kept.map(k=>k.best).sort((a,b)=>compare(a,b,sort));
}
// The area a representative stands for (mergeEntries): how many places it gathers and the span of their times.
const AREA_M=300,AREA_RISE_M=10,AREA_MS=60*60000,AREA_SEES_M=10,areas=new WeakMap(),areaOf=entry=>areas.get(entry)||null;
const areaMembers=new WeakMap(),previewGroups=new WeakMap(),recordedMembers=new WeakMap();
const membersOf=entry=>areaMembers.get(entry)||[entry],previewFor=row=>previewGroups.get(row)||null;
const positionPlace=row=>typeof AstroNotesShooting!=='undefined'&&AstroNotesShooting.candidatePlace?AstroNotesShooting.candidatePlace(row):row.place;
const positionKey=row=>candidateKey({...row,place:positionPlace(row),event:{...row.event,partId:null,matchMode:null}});
function areaText(area){
 if(!area)return '';const clock=at=>new Date(at+32400000).toISOString().slice(11,16);
 const from=Number.isFinite(area.fromAt)?clock(area.fromAt):'',to=Number.isFinite(area.toAt)?clock(area.toAt):'',span=from&&to&&from!==to?from+'〜'+to:'';
 // One place with several times still says its times; one place with one time says nothing.
 return area.count>1?'この付近'+area.count+'地点'+(span?' ・ '+span:''):span;
}
// 2026-11-14 ユーザー「重複しないような何かを考えて」: 新しい撮影地点には自分の記録に無い場所だけを出す。記録の撮影地点から
// RECORD_M以内で、立つ高さ（足元＋その上の高さ）の差がRECORD_RISE_M以内の行は、記録の撮影地点の側に出るので出さない。
const RECORD_M=100,RECORD_RISE_M=10;
// The foreground quota counts new places, not several times at one place.
// Reuse the list's height, opposite-bank and area rules without changing any
// real event or the entries that the list presents.
function countNewPlaces(rows,places,facilities){
 const entries=rows.filter(row=>!inRecords(row,places)).map((row,index)=>({row:{...row,event:{...row.event,at:0}},types:kinds(row,facilities),show:true,index}));
 return mergeEntries(entries,'recommended').length;
}
function inRecords(row,places){
 const p=row?.place,o=row?.assumedObserver||{};if(!p||!Array.isArray(places)||!places.length)return false;
 const ground=p.groundManualM??p.elevation??o.elevation,up=p.standAglM??p.eyeHeightAGL??o.eyeM,stand=Number.isFinite(ground)&&Number.isFinite(up)?ground+up:null;
 return places.some(f=>{if(!(metres(f,p)<=RECORD_M))return false;const g=f.groundManualM??f.elevation,h=f.standAglM??f.eyeHeightAGL;
  if(stand===null||!Number.isFinite(g)||!Number.isFinite(h))return !Number.isFinite(up)||!Number.isFinite(h)||Math.abs(up-h)<=RECORD_RISE_M;
  return Math.abs(stand-(g+h))<=RECORD_RISE_M;});
}
// Only this provider's fixed surveyed wrapper has the same (position, height)
// before and after solving. A surface seed may move and must never use this.
function fixedSurveyedInRecords(point,targetId,places){
 const shape=point?.surfaceGeometry,source=point?.sourceEvidence,id='surveyed/'+source?.sourceId;
 if(source?.kind!=='surveyed-viewpoint'||point.quality!=='surveyed-viewpoint'||point.sourceId!==id||point.surfaceId!==id||point.standingSurfaceKnown!==true
  ||!targetId||!Array.isArray(point.surveyedTargets)||!point.surveyedTargets.includes(targetId)||!shape||!Array.isArray(shape.lines)||!Array.isArray(shape.polygons)||shape.lines.length||shape.polygons.length
  ||shape.position?.latitude!==point.latitude||shape.position?.longitude!==point.longitude||point.surfaceAglM!==0
  ||point.surfaceElevationM!=null||point.standingElevationM!=null||point.surfaceHeightM!=null&&point.surfaceHeightM!==0||point.heightBasis==='constant-absolute-floor'
  ||![point.latitude,point.longitude,point.groundM,point.eyeM].every(Number.isFinite)||point.eyeM<0)return false;
 return inRecords({place:{latitude:point.latitude,longitude:point.longitude,elevation:point.groundM,groundManualM:point.groundM,standAglM:point.eyeM,eyeHeightAGL:point.eyeM}},places);
}
function metres(a,b){
 if(![a?.latitude,a?.longitude,b?.latitude,b?.longitude].every(Number.isFinite))return Infinity;
 const r=Math.PI/180,x=(b.longitude-a.longitude)*r*Math.cos((a.latitude+b.latitude)*r/2),y=(b.latitude-a.latitude)*r;return Math.hypot(x,y)*6371008.8;
}
const groups=new Map(),windows=new Map(),boundNodes=new WeakSet();
// The list opens in time order (2026-11-11 ユーザー「並びのデフォルトを時刻順で」); おすすめ順 stays one tap away.
let control=null,list=null,scope='',filterScope='',revision=AstroNotesLibrary.gate(),loadLabels=async()=>({}),ports={},time='all',kind='all',sort='time';
let visibleEntries=[],selectedId=null,mapPanel=null,mapInstance=null,mapMode=false,mapHits=[],mapScroll=null,mapFitPending=false,suspendedView=null;
let compactMode=false,refinementOpen=false;
// 2026-12-27 ユーザー「おすすめ3件の表示と営業時間の調査を進めて」: 探すの一覧は上におすすめ、残りは「ほかの候補」に畳む。
// null は未操作。一覧が短い（3件以下）間は畳まない。
let othersOpen=null,othersCount=0;
const othersShown=()=>othersOpen??visibleEntries.length<=3;
const columns='minmax(0,1fr) 50px 64px 70px';
const refinementIcon='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
 '<path d="M4 7h6m4 0h6M4 12h10m4 0h2M4 17h2m4 0h10"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="17" r="2"/></svg>';
const sortOptions=[['time','早い時刻順'],['time-desc','遅い時刻順'],['recommended','おすすめ順'],['name','地点名順'],['name-desc','地点名の逆順'],
 ['kind','種類順'],['kind-desc','種類の逆順'],['distance-desc','遠い順'],['distance','近い順'],['angle','低い角度順'],['angle-desc','高い角度順']];
const day=at=>globalThis.AstroNotesCandidateDiscovery?.day(at)??globalThis.AstroNotes.Jst.dayStart(at);
// 候補を地図の選択へ渡すときの条件の鍵（天体・目標・位置・縁・日・重ね方）。記録の候補（myplaces）と探す（ui.js）が同じものを使う。
const contextKey=s=>JSON.stringify([s.body,s.target,s.partId,s.limb,day(s.at),s.matchMode||'limb']);
const clockText=at=>Number.isFinite(at)?new Date(at+32400000).toISOString().slice(11,16):'時刻未確認';
const uncertainty=row=>[row.record?.result==='partial'?'一部見える対象':'',row.quality?.surveyed?'調査で確認':'',row.quality?.hiddenBelow?.text||'',
 row.quality?.visibility==='unknown'?'見通し未確認':'',row.quality?.buildingHeights==='estimated'?'建物の高さは推定':'',row.quality?.trees==='unread'?'木の高さ未確認':'',
 row.quality?.upperTower?.nearTrees?'すぐ近くに木（立つ位置は現地で確認）':'',row.quality?.upperTower?.assumedStructures?'途中の高架の高さ未確認':'',row.frame?.status==='unknown'?'全体の画角未確認':''].filter(Boolean);
function configure(value){if(typeof value==='function')loadLabels=value;else if(value){ports={...ports,...value};if(typeof value.loadLabels==='function')loadLabels=value.loadLabels;}}
function planKey(plan){return typeof ports.requestKey==='function'?ports.requestKey(plan):JSON.stringify([plan.requestKey,plan.owner,plan.body,plan.target,plan.partId,plan.limb,plan.matchMode,plan.composition,plan.compositionInvalid,plan.timeSpec||null,day(plan.at),plan.atmosphere,
plan.cameraHeight]);}
function locationText(row){
 const {name,riverName,subtitle}=row.place;
 const address=row.labels?.address?.status==='matched'||row.record&&subtitle?subtitle:row.placeKind==='riverbank'||row.record?row.labels?.coordinate:null;
 const river=riverName&&!name?.includes(riverName)?riverName:null;
 return [river,address].filter(Boolean).join(' ・ ');
}
// One display policy for the list, map details and position choices. Reuse the
// solved body direction; projecting named target points never solves an event.
const partProjections=new WeakMap();
const partName=part=>part.name.replace(/（[^）]*）/g,'').replace(/の上端$/,'').trim();
const mountain=target=>!!(ports.isMountain?.(target)||target?.rim||target?.kind==='mountain'||target?.id==='fuji'||target?.parts?.length===1&&Math.abs(target.parts[0].m-target.groundM)<.5);
function projectedParts(row,plan,geometryFrom=ports.geometryFrom){
 const e=row.event,p=positionPlace(row),t=plan.target;
 if(!e||!p||!t||!geometryFrom||plan.matchMode==='limb'||plan.composition||e.composition||!['sun','moon'].includes(plan.body)||mountain(t)||
  plan.partId&&plan.partId!=='__whole'||![e.altitude,e.azimuth,e.radius,p.latitude,p.longitude,p.groundManualM??p.elevation].every(Number.isFinite)||e.radius<=0)return [];
 const o={...p,elevation:p.groundManualM??p.elevation,eyeM:p.standAglM??p.eyeHeightAGL??1.5};
 const key=JSON.stringify([t.id,t.latitude,t.longitude,t.groundM,t.parts,o.latitude,o.longitude,o.elevation,o.eyeM,ports.geometryKey?.(),e.altitude,e.azimuth,e.radius,e.targetAltitude]);
 const cached=partProjections.get(e);if(cached?.key===key&&cached.geometryFrom===geometryFrom)return cached.parts;
 const parts=(t.parts||[]).filter(p=>typeof p.name==='string'&&p.name.trim()).map(part=>({part,g:geometryFrom(o,t,{partId:part.id,eyeM:o.eyeM})})).filter(p=>[p.g?.angle,p.g?.azimuth].every(Number.isFinite));
 // The event's reference angle belongs to its solver settings. Only transfer
 // relative part heights, rather than silently applying today's atmosphere.
 const reference=parts.find(p=>p.part.id===t.parts?.[0]?.id),shift=reference&&Number.isFinite(e.targetAltitude)?e.targetAltitude-reference.g.angle:0,rad=Math.PI/180;
 for(const p of parts){p.angle=p.g.angle+shift;const a=e.altitude*rad,b=p.angle*rad,d=(e.azimuth-p.g.azimuth)*rad;
  p.score=Math.acos(Math.max(-1,Math.min(1,Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(d))))/rad/e.radius;}
 partProjections.set(e,{key,geometryFrom,parts});return parts;
}
function wholePassage(row,plan,parts){
 if(plan.matchMode!=='overlap'||plan.partId&&plan.partId!=='__whole'||mountain(plan.target)||plan.composition||row.event?.composition)return '';
 const e=row.event;if(!['sun','moon'].includes(plan.body)||!Number.isFinite(e?.radius)||e.radius<=0)return '';
 const near=parts.filter(p=>p.score<=1).sort((a,b)=>a.score-b.score)[0];
 if(near)return partName(near.part)+'付近を通過';
 const levels=[...parts].sort((a,b)=>b.angle-a.angle);
 const vertical=levels.length>1&&levels.every(p=>metres({latitude:p.part.latitude??plan.target.latitude,longitude:p.part.longitude??plan.target.longitude},
  {latitude:levels[0].part.latitude??plan.target.latitude,longitude:levels[0].part.longitude??plan.target.longitude})<=5)&&levels[0].angle-levels.at(-1).angle>0;
 if(vertical&&Number.isFinite(e.altitude)){
  const below=levels.findIndex(p=>e.altitude>=p.angle);
  if(below>0)return partName(levels[below-1].part)+'と'+partName(levels[below].part)+'の間を通過';
  if(below<0)return partName(levels.at(-1).part)+'より下を通過';
 }
 const v=e.targetPosition;if(!v||![v.x,v.y].every(Number.isFinite))return '';
 if(v.y>=.9)return 'てっぺん付近を通過';
 const x=v.x<1/3?'左':v.x>2/3?'右':'',y=v.y<1/3?'下部':v.y>2/3?'上部':'中央';
 return (x?y+'の'+x+'寄り':y+'付近')+'を通過';
}
function passageOf(row,plan){
 if(!plan?.target)return '';
 const e=row.event||{},part=plan.target.parts?.find(p=>p.id===plan.partId)||(!plan.partId?plan.target.parts?.[0]:null);
 if(plan.matchMode==='limb')return ports.alignmentText?.(plan.target,plan)||'旧条件の候補';
 const whole=wholePassage(row,plan,projectedParts(row,plan));if(whole)return whole;
 const passage=typeof AstroNotesShooting==='undefined'?'':AstroNotesShooting.passageText(e,plan);if(passage)return passage;
 // Sparse geometric server results do not contain a solved disc position.
 if(plan.matchMode==='overlap')return plan.partId&&plan.partId!=='__whole'?(ports.alignmentText?.(plan.target,plan)||part?.name&&part.name+'を通過'||'指定部位の候補'):'全体に重なる候補';
 return '';
}
const candidateTimeText=row=>{
 const w=row.spatialWindow;
 if(!w||![w.fromAt,w.toAt].every(Number.isFinite)||w.toAt<w.fromAt)return clockText(row.event?.at);
 const from=clockText(w.fromAt),to=clockText(w.toAt),next=day(w.toAt)>day(w.fromAt)?'翌':'';
 return from===to&&!next?from:from+'〜'+next+to;
};
// A saved place is grouped by its connected sampled interval, never by name.
function recordedEntries(rows){
 const groups=new Map();
 for(const row of rows){
  const source=row.sourcePlaceId??row.place.sourcePlaceId??row.place.id,eye=row.assumedObserver?.eyeM??row.place.standAglM??row.place.eyeHeightAGL??null;
  const scope=[row.body??null,row.target?.id??null,row.event.partId??null,row.event.limb??null,row.event.matchMode??null,day(row.spatialWindow?.fromAt??row.event.at)];
  const key=JSON.stringify([source,eye,scope,row.spatialWindow?.id??candidateKey(row)]);
  let group=groups.get(key);if(!group){group={first:row,rows:[]};groups.set(key,group);}group.rows.push(row);if(row.event.at<group.first.event.at)group.first=row;
 }
 for(const g of groups.values())recordedMembers.set(g.first,g.rows);
 return [...groups.values()].map(g=>g.first).sort((a,b)=>(a.spatialWindow?.fromAt??a.event.at)-(b.spatialWindow?.fromAt??b.event.at));
}
// Labels reuse the solved celestial direction. Target-point geometry is local,
// with no ephemeris, terrain requests or new search for a position switch.
function positionChoices(rows,plan,geometryFrom=ports.geometryFrom){
 const unique=[...new Map(rows.map(row=>[positionKey(row),row])).values()].sort((a,b)=>a.event.at-b.event.at),shortcuts=new Map();
 const choices=unique.map(row=>{
  const e=row.event,parts=projectedParts(row,plan,geometryFrom);
  for(const {part,score} of parts){
   if(score>1)continue;
   const prev=shortcuts.get(part.id);if(!prev||score<prev.score)shortcuts.set(part.id,{row,score,partId:part.id,label:partName(part)+'付近'});
  }
  const nearest=parts.filter(p=>p.score<=1).sort((a,b)=>a.score-b.score)[0];
  const passage=wholePassage(row,plan,parts)||(nearest?partName(nearest.part)+'付近':passageOf(row,plan))||'重なる位置';
  return {row,key:positionKey(row),passage,label:clockText(e.at)+' ・ '+passage};
 });
 return {choices,shortcuts:[...shortcuts.values()].map(s=>({...s,key:positionKey(s.row)}))};
}
// All recorded-candidate surfaces share this projection and renderer. Labels do not
// trigger a solve. Each host owns a render ticket; old labels cannot replace a new list.
const recordedRenders=new WeakMap();
function recordedPlan(row,plan={}){
 const e=row.event;return {...plan,target:row.target||plan.target,body:row.body||plan.body,
  partId:Object.hasOwn(e,'partId')?e.partId:plan.partId,limb:e.limb??plan.limb,matchMode:e.matchMode??plan.matchMode};
}
const recordedHeightScope=(row,targetId=null)=>JSON.stringify([row.sourcePlaceId??row.place.sourcePlaceId??row.place.id,row.target?.id??targetId]);
function recordedRow(raw,rows,labels,heights=null,targetId=null){
 const projected={...raw,place:positionPlace(raw)},labelled=globalThis.AstroNotesCandidateLabels?.enrich(projected,labels)||projected;
 const row={...labelled,place:{...labelled.place,name:raw.place.name,subtitle:labelled.place.subtitle||raw.place.subtitle||''},record:raw.record||{},quality:{...raw.quality}};
 if(!Number.isFinite(row.quality.targetAngleDeg)&&Number.isFinite(row.event.targetAltitude))row.quality.targetAngleDeg=row.event.targetAltitude;
 const source=raw.sourcePlaceId??raw.place.sourcePlaceId??raw.place.id,eye=raw.assumedObserver?.eyeM??raw.place.standAglM??raw.place.eyeHeightAGL;
 if(Number.isFinite(eye)&&(raw.heightSearch||raw.place.eyeHeightRangeAGL||(heights?heights.get(recordedHeightScope(raw,targetId))?.size>1:rows.some(r=>recordedHeightScope(r,targetId)===recordedHeightScope(raw,targetId)&&
  (r.assumedObserver?.eyeM??r.place.standAglM??r.place.eyeHeightAGL)!==eye))))row.heightNote='撮影高さ 地上'+eye+'m';
 return row;
}
async function renderRecorded(box,rows,plan,{select,current=()=>true,context=false,heading=null,last=null,rowClass='explore-record-row',rowId=null,heightRows=rows,aggregate=true,decorate=null,compact=true}={}){
 const ticket={},live=()=>recordedRenders.get(box)===ticket&&current()&&box.isConnected;recordedRenders.set(box,ticket);
 let labels={};try{if(rows.length)labels=await loadLabels()||{};}catch(e){globalThis.AstroNotesErrors?.note('candidates.record-labels',e);}
 if(!live())return null;
 const listed=aggregate?recordedEntries(rows):rows,selected=last?[...listed.filter(r=>!last(r)),...listed.filter(r=>last(r))]:listed,nodes=[],heights=new Map(),unclassified=[];
 for(const r of [...rows,...heightRows]){const id=recordedHeightScope(r,plan?.target?.id),h=r.assumedObserver?.eyeM??r.place.standAglM??r.place.eyeHeightAGL;
  if(Number.isFinite(h)){if(!heights.has(id))heights.set(id,new Set());heights.get(id).add(h);}}
 const previous=new Map([...box.querySelectorAll('[data-recorded-key]')].map(n=>[n.dataset.recordedKey,n]));
 const headings=new Map([...box.querySelectorAll('h3.record-opportunity-day')].map(n=>[n.textContent,n]));
 let processed=0,lastHeading=null;
 for(const raw of selected){
  if(++processed%12===0){await new Promise(r=>setTimeout(r,0));if(!live())return null;}
  const selectedPlan=recordedPlan(raw,plan||{});previewGroups.set(raw,{plan:selectedPlan,rows:recordedMembers.get(raw)||[raw]});
  const row=recordedRow(raw,rows,labels,heights,selectedPlan.target?.id),key=JSON.stringify([raw.id??null,raw.sourcePlaceId??raw.place.sourcePlaceId??raw.place.id,raw.body,raw.target?.id,candidateKey(raw)]);
  const button=previous.get(key)||document.createElement('button');button.type='button';button.className='list-item candidate-record-row '+rowClass;button.dataset.recordedKey=key;
  if(heading){const text=heading(raw);if(text!==lastHeading){lastHeading=text;const h=headings.get(text)||document.createElement('h3');h.className='record-opportunity-day';h.textContent=text;nodes.push(h);}}
  const types=kinds(row,labels.facilities);
  formatRow(button,row,types,selectedPlan,compact);
  if(types.includes('unknown'))unclassified.push({button,row,selectedPlan,key});
  let identity=button.querySelector('[data-candidate-context]');
  if(context){if(!identity){identity=document.createElement('span');identity.dataset.candidateContext='';identity.className='tiny sub-line';identity.style.gridColumn='1 / -1';button.append(identity);}
   identity.textContent=[ports.bodyName?.(selectedPlan.body)||selectedPlan.body,selectedPlan.target?.name].filter(Boolean).join(' × ');
   button.append(identity);
  }else identity?.remove();
  if(rowId)button.dataset.opportunityId=rowId(raw);
  if(decorate)decorate(button,raw,selectedPlan,row);
  button.onclick=()=>{if(current())select(raw);};nodes.push(button);
 }
 if(!live())return null;
 // Reuse existing buttons, including their focus, when a page is appended.
 let cursor=box.firstChild;
 for(const n of nodes){if(n===cursor)cursor=cursor.nextSibling;else box.insertBefore(n,cursor);}
 while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
 // Commit first. Context arrives in place without restarting the list, search,
 // ephemeris or visibility calculation. Stop queued work for a superseded host.
 if(ports.placeContext&&unclassified.length)void (async()=>{
  let changed=false;
  for(const {button,row,selectedPlan,key}of unclassified){
   await new Promise(r=>setTimeout(r,0));if(!live())return;
   const result=await ports.placeContext.read(positionPlace(row));
   if(!live())return;
   if(result&&button.dataset.recordedKey===key){formatRow(button,row,kinds(row,labels.facilities),selectedPlan,compact);changed=true;}
  }
  if(changed&&live()&&groups.has(box))void apply();
 })().catch(e=>globalThis.AstroNotesErrors?.note('candidates.place-context',e));
 return selected.length;
}

const angleMarkup=new WeakMap();
function renderCandidateAngle(cell,angle,compact){
 const known=Number.isFinite(angle),rounded=Math.round(angle),degrees=Math.abs(rounded);
 const direction=known?(degrees?(rounded<0?'down':'up'):'level'):'unknown';
 const label=direction==='level'?'水平':direction==='down'?'俯角':'仰角';
 let icon=cell.querySelector('[data-angle-icon]'),text=cell.querySelector('[data-angle-label]');
 if(!text){
  cell.setAttribute('role','img');
  icon=document.createElement('span');icon.dataset.angleIcon='';icon.setAttribute('aria-hidden','true');
  text=document.createElement('span');text.dataset.angleLabel='';cell.replaceChildren(icon,text);
 }
 const markup=known?ports.angleIcons?.[direction]||'':'';
 if(angleMarkup.get(icon)!==markup){icon.innerHTML=markup;angleMarkup.set(icon,markup);}
 icon.hidden=!markup;cell.hidden=compact&&!known;
 const value=known?(compact?label+' '+degrees:rounded)+'°':'—';
 if(text.textContent!==value)text.textContent=value;
 const description=known?(degrees?'対象の'+label+' '+degrees+'度、水平より'+(direction==='down'?'下':'上')+'を見る角度':'対象は水平、0度'):'対象の角度 不明';
 if(cell.getAttribute('aria-label')!==description)cell.setAttribute('aria-label',description);
}
function formatRow(node,row,types,plan,compact=compactMode){
 // A registered row may move between hosts. Its existing DOM owns its layout.
 if(node.hasAttribute('data-candidate-columns'))compact=!!node.querySelector('[data-candidate-meta]');
 if(!node.hasAttribute('data-candidate-columns')){
  const notes=[...node.querySelectorAll('.sub-line')].filter(n=>!n.hasAttribute('data-place-kind')).map(n=>n.textContent.replace(/^\d{2}:\d{2}・/,'').replace(/ · \d{2}:\d{2}/,''));
  node.replaceChildren();node.dataset.candidateColumns='';
  Object.assign(node.style,{display:'grid',gridTemplateColumns:compact?'minmax(0,1fr) max-content':columns,columnGap:'8px',rowGap:'4px',alignItems:'start',textAlign:'left',padding:'12px 0',minHeight:'44px'});
  const title=document.createElement('span');title.dataset.candidatePlace='';Object.assign(title.style,{minWidth:'0',overflowWrap:'anywhere',fontSize:'14px',fontWeight:'600'});
  const clock=document.createElement('span');clock.dataset.candidateTime='';clock.textContent=candidateTimeText(row);Object.assign(clock.style,{fontSize:'14px',fontVariantNumeric:'tabular-nums',whiteSpace:'nowrap'});
  const kind=document.createElement('span');kind.dataset.placeKind='';Object.assign(kind.style,{fontSize:'14px',minWidth:'0',overflowWrap:'anywhere'});
  const angle=document.createElement('span');angle.dataset.candidateAngle='';Object.assign(angle.style,{fontSize:'14px',fontVariantNumeric:'tabular-nums',whiteSpace:'nowrap',textAlign:'right'});node.append(title,clock);
  if(compact){const meta=document.createElement('span');meta.className='tiny sub-line';meta.dataset.candidateMeta='';
   Object.assign(meta.style,{gridColumn:'1 / -1',display:'flex',flexWrap:'wrap',gap:'4px 10px'});meta.append(kind,angle);node.append(meta);}
  else node.append(kind,angle);
  if(notes.length){const detail=document.createElement('span');detail.className='tiny sub-line';detail.textContent=notes.join(' · ');Object.assign(detail.style,{gridColumn:'1 / -1',whiteSpace:'normal',overflowWrap:'anywhere'});node.append(detail);}
 }
 const title=node.querySelector('[data-candidate-place]');if(title.textContent!==row.place.name)title.textContent=row.place.name;
 node.querySelector('[data-place-kind]').textContent=types.map(t=>names[t]).join('・');
 node.querySelector('[data-candidate-time]').textContent=candidateTimeText(row);
 const angleCell=node.querySelector('[data-candidate-angle]');
 if(angleCell)renderCandidateAngle(angleCell,angleOf(row),compact);
 const location=locationText(row);let address=node.querySelector('[data-candidate-address]');
 if(location){
  if(!address){address=document.createElement('span');address.dataset.candidateAddress='';address.className='tiny sub-line';Object.assign(address.style,{gridColumn:'1 / -1',whiteSpace:'normal',overflowWrap:'anywhere'});
   const before=node.querySelector('[data-candidate-meta],[data-candidate-area],[data-candidate-composition],[data-candidate-uncertainty]');if(before)node.insertBefore(address,before);else node.append(address);}
  if(address.textContent!==location)address.textContent=location;
 }else address?.remove();
 showDistance(node,towards(row,plan),compact);
 const passage=passageOf(row,plan);let position=node.querySelector('[data-candidate-passage]');
 if(passage){if(!position){position=document.createElement('span');position.dataset.candidatePassage='';position.className='tiny sub-line';Object.assign(position.style,{gridColumn:'1 / -1',whiteSpace:'normal',overflowWrap:'anywhere'});
  const before=node.querySelector('[data-candidate-composition],[data-candidate-uncertainty]');if(before)node.insertBefore(position,before);else node.append(position);}if(position.textContent!==passage)position.textContent=passage;}else position?.remove();
 const own=row.event?.overlapTargetId,overlapped=own&&plan.overlapMembers?.find(m=>m.target.id===own)?.target||plan.target;
 const framed=compositionText(row,mountain(overlapped));let line=node.querySelector('[data-candidate-composition]');
 if(framed){if(!line){line=document.createElement('span');line.dataset.candidateComposition='';line.className='tiny sub-line';Object.assign(line.style,{gridColumn:'1 / -1',whiteSpace:'normal',overflowWrap:'anywhere'});
  const before=node.querySelector('[data-candidate-uncertainty]');if(before)node.insertBefore(line,before);else node.append(line);}line.textContent=framed;}else line?.remove();
 const w=row.spatialWindow,movement=w?(w.kind==='line'?'線上':'範囲内')+(w.count>1&&w.toAt>w.fromAt?'で移動':'の候補'):row.shapeType?(row.shapeType==='line'?'線上':'範囲内')+'の候補':'';
 const detail=[movement,row.heightNote||''].filter(Boolean).join(' ・ ');let spatial=node.querySelector('[data-candidate-spatial]');
 if(detail){if(!spatial){spatial=document.createElement('span');spatial.dataset.candidateSpatial='';spatial.className='tiny sub-line';spatial.style.gridColumn='1 / -1';node.append(spatial);}spatial.textContent=detail;}else spatial?.remove();
 const unconfirmed=uncertainty(row);let note=node.querySelector('[data-candidate-uncertainty]');
 if(unconfirmed.length){if(!note){note=document.createElement('span');note.dataset.candidateUncertainty='';note.className='tiny sub-line';Object.assign(note.style,{gridColumn:'1 / -1',whiteSpace:'normal',overflowWrap:'anywhere'});node.append(note);}note.textContent=unconfirmed.join(' ・ ');
 }else note?.remove();
}
function showDistance(node,to,compact){
 let line=node.querySelector('[data-candidate-distance]');
 if(!to){line?.remove();return;}
 if(!line){line=document.createElement('span');line.dataset.candidateDistance='';
  if(compact)node.querySelector('[data-candidate-meta]').append(line);
  else{line.className='tiny sub-line';line.style.gridColumn='1 / -1';node.insertBefore(line,node.querySelector('[data-candidate-passage],[data-candidate-composition],[data-candidate-uncertainty]'));}}
 const text='対象まで'+distanceText(to.km)+(to.direction?'（'+to.direction+'）':'');if(line.textContent!==text)line.textContent=text;
}
// Under a representative row: the places and times of its area (2026-11-14).
function showArea(node,area){
 const text=areaText(area);let line=node.querySelector('[data-candidate-area]');
 if(!text){line?.remove();return;}
 if(!line){line=document.createElement('span');line.dataset.candidateArea='';line.className='tiny sub-line';Object.assign(line.style,{gridColumn:'1 / -1',whiteSpace:'normal',overflowWrap:'anywhere'});
  if(compactMode)node.querySelector('[data-candidate-meta]').append(line);
  else node.insertBefore(line,node.querySelector('[data-candidate-composition],[data-candidate-uncertainty]'));}
 if(line.textContent!==text)line.textContent=text;
}
function createHeader(){
 const header=document.createElement('div');header.className='candidate-list-heading';header.dataset.candidateHeaders='';header.setAttribute('role','group');header.setAttribute('aria-label','候補の並べ替え');
 Object.assign(header.style,{display:'grid',gridTemplateColumns:columns,gap:'8px',borderBottom:'1px solid var(--line)',marginTop:'8px'});
 for(const [key,label]of [['name','地点'],['time','時刻'],['kind','種類'],['angle','角度']]){const button=document.createElement('button');button.type='button';button.dataset.candidateSort=key;button.dataset.label=label;
 Object.assign(button.style,{minWidth:'0',minHeight:'44px',padding:'8px 0',border:'0',borderRadius:'0',background:'transparent',boxShadow:'none',textAlign:'left',fontSize:'14px',fontWeight:'600',whiteSpace:'nowrap'});button.onclick=()=>{sort=sort===key?key+'-desc':key;updateHeaders();apply();};
 header.append(button);}return header;
}
function updateHeaders(){
 if(!control)return;
 if(compactMode){const picker=control.querySelector('#candidateSort');if(picker)picker.value=sort;return;}
 const key=sort.replace(/-desc$/,''),descending=sort.endsWith('-desc');
 for(const button of control.querySelectorAll('[data-candidate-sort]')){const active=button.dataset.candidateSort===key;button.textContent=button.dataset.label+(active?(descending?' ↓':' ↑'):' ↕');
 button.setAttribute('aria-label',button.dataset.label+(active?'、現在は'+(descending?'降順':'昇順')+'。':'。')+(active&&!descending?'降順':'昇順')+'に並べ替え');button.setAttribute('aria-pressed',String(active));button.style.color=active?'var(--accent)':'var(--secondary)';}
 const reset=control.querySelector('[data-candidate-recommended]');if(reset)reset.hidden=sort==='recommended';
}
function button(label,handler){const b=document.createElement('button');b.type='button';b.className='fav-btn';b.textContent=label;b.style.minHeight='44px';b.onclick=handler;return b;}
function setMapDisplay(on){
 const toggle=control?.querySelector('#candidateMapToggle'),header=control?.querySelector('[data-candidate-headers]');
 if(!toggle)return;
 const label=toggle.querySelector('[data-candidate-map-label]')||toggle;
 label.textContent=on?'一覧に戻る':compactMode?'地図':'地図で見る';toggle.setAttribute('aria-expanded',String(on));
 if(header)header.hidden=on;
 if(list)list.hidden=on;
}
function compactToolbar(status,toggle,filters){
 const toolbar=document.createElement('header');toolbar.className='candidate-results-toolbar';
 const title=document.createElement('div');title.className='candidate-results-title';
 const heading=document.createElement('h2');heading.id='exploreResultsHeading';heading.textContent='撮影候補';title.append(heading,status);
 toggle.classList.add('candidate-results-action');toggle.innerHTML=ports.mapIcon||'';
 const mapLabel=document.createElement('span');mapLabel.dataset.candidateMapLabel='';mapLabel.textContent='地図';toggle.append(mapLabel);
 const refine=document.createElement('details');refine.id='candidateRefinement';refine.open=refinementOpen;
 const summary=document.createElement('summary');summary.className='candidate-results-action';summary.setAttribute('aria-label','絞り込み・並べ替え');summary.innerHTML=refinementIcon+'<span>絞り込み</span>';
 refine.append(summary,filters);
 refine.addEventListener('toggle',()=>{if(control?.contains(refine))refinementOpen=refine.open;});
 refine.addEventListener('keydown',event=>{if(event.key==='Escape'&&refine.open){event.preventDefault();event.stopPropagation();refine.open=false;summary.focus({preventScroll:true});}});
 toolbar.append(title,toggle,refine);return toolbar;
}
function mount(panel,plan,{compact=panel.closest('#exploreNewPlaces')!==null}={}){
 const next=planKey(plan),nextFilters=typeof ports.filterKey==='function'?ports.filterKey(plan):next;
 const modeChanged=compact!==compactMode;
 if(next!==scope||modeChanged){
  const previous=scope,keepFilters=nextFilters===filterScope;
  if(mapPanel)mapPanel.querySelector('.mapwrap')?._mapShell?.setWide(false);
  for(const g of groups.values())for(const node of g.nodes)node.remove();
  scope=next;filterScope=nextFilters;groups.clear();windows.clear();visibleEntries=[];selectedId=null;revision.cancel();mapMode=false;mapHits=[];
  if(!keepFilters){time=kind='all';sort='time';refinementOpen=false;}
  othersOpen=null;
  compactMode=compact;
  if(!keepFilters||modeChanged){control?.remove();control=null;list=null;}
  else if(control){list?.replaceChildren();setMapDisplay(false);control.querySelector('#candidateMapToggle').disabled=true;
   const status=control.querySelector('[data-filter-status]');status.textContent='';status.hidden=true;
   if(compactMode)control.hidden=true;
   const reset=control.querySelector('#candidateResetFilters');if(reset)reset.hidden=true;}
  if(mapPanel)mapPanel.hidden=true;
  if(previous)queueMicrotask(()=>{if(scope===next&&panel.isConnected)globalThis.MyPlacesUI?.renderPickerPanel(panel);});
 }
 if(!control?.isConnected){
  control=document.createElement('section');control.id='candidateListControls';control.className='aim-disclosure';Object.assign(control.style,{padding:'12px 0',marginTop:'12px'});
  if(compactMode){control.dataset.compact='';control.hidden=true;control.setAttribute('aria-labelledby','exploreResultsHeading');}
  else control.setAttribute('aria-label','この日の候補の絞り込みと並び順');
  const filters=document.createElement('div');filters.className='candidate-filter-fields';
  const add=(label,id,options,value,change)=>{const l=document.createElement('label');l.className='tiny';Object.assign(l.style,{display:'grid',gridTemplateColumns:'76px minmax(0,1fr)',alignItems:'center',gap:'12px',margin:'0 0 8px',fontSize:'14px'});l.textContent=label;
  const s=document.createElement('select');s.id=id;s.setAttribute('aria-label',label);Object.assign(s.style,{width:'100%',minWidth:'0',maxWidth:'100%',minHeight:'44px',margin:'0',fontSize:'16px'});for(const [v,n]of options)s.add(new Option(n,v));s.value=value;s.onchange=()=>{change(s.value);apply();
  };l.append(s);filters.append(l);};
  add('時間帯','candidateTimeFilter',[['all','すべての時間'],['rise','出の前後1時間'],['set','入の前後1時間']],time,v=>time=v);
  add('場所の種類','candidateKindFilter',[['all','すべての種類'],...Object.entries(names)],kind,v=>kind=v);
  const toggle=button('地図で見る',()=>showMap(!mapMode));toggle.id='candidateMapToggle';toggle.disabled=true;toggle.setAttribute('aria-expanded','false');
  const status=document.createElement('p');status.className='tiny candidate-filter-status';status.dataset.filterStatus='';status.setAttribute('role','status');status.style.margin='12px 0 0';
  if(compactMode){
   add('並べ替え','candidateSort',sortOptions,sort,v=>sort=v);
   const clear=button('絞り込みを解除',()=>{
    time=kind='all';control.querySelector('#candidateTimeFilter').value=time;control.querySelector('#candidateKindFilter').value=kind;
    control.querySelector('#candidateRefinement > summary').focus({preventScroll:true});apply();
   });clear.id='candidateResetFilters';clear.hidden=true;
   control.append(compactToolbar(status,toggle,filters),clear);
  }else{
   const actions=document.createElement('div');actions.className='candidate-list-actions';Object.assign(actions.style,{display:'flex',gap:'8px',flexWrap:'wrap'});
   const reset=button('おすすめ順にする',()=>{sort='recommended';updateHeaders();apply();});reset.dataset.candidateRecommended='';
   actions.append(toggle,reset);control.append(filters,actions,status,createHeader());
  }
  list=document.createElement('div');list.id='candidateUnifiedResults';control.append(list);
  if(mapPanel)control.append(mapPanel);updateHeaders();
 }
 if(panel.firstElementChild!==control)panel.prepend(control);return control;
}
// What the pure recommender needs for one entry: where it stands, the nearest station and whether its facility is open then.
function recommendItem(entry,labels){
 const R=globalThis.AstroNotesCandidateRecommend,row=entry.row,position=positionPlace(row);
 return {entry,row,position,km:entry.km,mountain:mountain(entry.group.plan.target),closeWanted:entry.group.plan.maxDistanceM>0,across:R.acrossRiver(row,position,entry.group.plan.target),...R.facilityOf(row,labels),station:R.nearestStation(position,labels.stations)};
}
function showAdvice(node,texts){
 let line=node.querySelector('[data-candidate-advice]');if(!texts.length){line?.remove();return;}
 if(!line){line=document.createElement('span');line.dataset.candidateAdvice='';line.className='sub-line';
  Object.assign(line.style,{gridColumn:'1 / -1',display:'grid',gap:'2px',whiteSpace:'normal',overflowWrap:'anywhere'});node.append(line);}
 const signature=JSON.stringify(texts);if(line.dataset.signature===signature)return;line.dataset.signature=signature;
 line.replaceChildren(...texts.map(([label,text])=>{const part=document.createElement('span');part.dataset.candidateAdviceKind=label;if(label==='reason')Object.assign(part.style,{color:'var(--text)',fontWeight:'600'});part.textContent=(label==='caution'?'注意：':'')+text;return part;}));
}
// Rows stay direct children of the list (its row styles and callers rely on that); the group headings sit between them.
function groupHeads(recommended,others){
 let title=list.querySelector('[data-candidate-recommended-heading]'),toggle=list.querySelector('#candidateOthersToggle');
 if(!recommended)title?.remove();
 else if(!title){title=document.createElement('h3');title.dataset.candidateRecommendedHeading='';title.textContent='おすすめ';Object.assign(title.style,{margin:'12px 0 4px',fontSize:'14px',fontWeight:'700'});}
 if(!recommended||!others)toggle?.remove();
 else if(!toggle){
  toggle=document.createElement('button');toggle.type='button';toggle.id='candidateOthersToggle';
  Object.assign(toggle.style,{display:'flex',justifyContent:'space-between',alignItems:'center',width:'100%',minHeight:'44px',margin:'8px 0 0',padding:'8px 0',border:'0',background:'transparent',boxShadow:'none',color:'var(--accent)',fontSize:'14px',fontWeight:'600',textAlign:'left'});
  toggle.append(document.createElement('span'),document.createElement('span'));toggle.lastChild.setAttribute('aria-hidden','true');
  toggle.onclick=()=>{othersOpen=!othersShown();foldOthers();};
 }
 othersCount=others;return {title:recommended?title:null,toggle:recommended&&others?toggle:null};
}
function revealSelected(){if(visibleEntries.some(e=>!e.recommended&&e.id===selectedId))othersOpen=true;}
function foldOthers(){
 const toggle=list?.querySelector('#candidateOthersToggle');
 for(const e of visibleEntries){const folded=!!toggle&&!e.recommended&&!othersShown();e.node.style.display=folded?'none':'grid';e.node.toggleAttribute('data-candidate-folded',folded);}
 if(!toggle)return;
 toggle.setAttribute('aria-expanded',String(othersShown()));
 const text=['ほかの候補 '+othersCount+'件',othersShown()?'閉じる ▴':'開く ▾'];[...toggle.children].forEach((n,i)=>{if(n.textContent!==text[i])n.textContent=text[i];});
}
function currentEntry(e){return !!e&&e.group===groups.get(e.box)&&e.box.isConnected&&e.group.current()&&control?.isConnected;}
async function apply(){
 const token=revision.next(),selection={time,kind,sort},status=control?.querySelector('[data-filter-status]');if(!status||!list)return;
 // The count already shown stays while the list is placed again, so the line does not flicker.
 if(status.hidden||!status.textContent){status.hidden=false;status.textContent='候補の絞り込みを確認しています…';}
 // The discovery owner republishes rows when optional labels arrive. Keep its
 // already verified rows selectable while those files are still loading.
 let labels={};try{if([...groups.values()].some(g=>g.rows.length))labels=ports.labelsSnapshot?ports.labelsSnapshot()||{}:await loadLabels()||{};}catch(e){globalThis.AstroNotesErrors?.note('candidates.labels',e);}
 if(!revision.current(token)||!control?.isConnected)return;
 const entries=[];let unknownTime=0,index=0;
 for(const [box,g]of groups){
  if(!box.isConnected||!g.current()){for(const node of g.nodes)node.remove();groups.delete(box);continue;}
  for(let i=0;i<g.rows.length;i++){
   const row=g.rows[i],node=g.nodes[i];if(!node)continue;const types=kinds(row,labels.facilities);let events=null;
   if(selection.time!=='all'){
    const obs=row.assumedObserver,key=JSON.stringify([g.plan.body,day(g.plan.at),obs,g.plan.atmosphere]);
    if(obs&&[obs.latitude,obs.longitude,obs.elevation].every(Number.isFinite)){
     if(!windows.has(key)){try{await AstroNotesBodies.ensure(g.plan.body);if(!revision.current(token)||!g.current())return;windows.set(key,AstroNotesCandidateComposition.windowEvents({...g.plan,timeWindow:{kind:'both',beforeMin:60,afterMin:60}},obs,AstroNotesBodies));}catch{windows.set(key,null);}}
     events=windows.get(key);
    }
    if(!events)unknownTime++;
   }
   const id=candidateKey(row);formatRow(node,row,types,g.plan);node.dataset.candidateKinds=types.join(',');node.dataset.candidateId=id;
   if(!boundNodes.has(node)){boundNodes.add(node);node.addEventListener('click',()=>{selectedId=node.dataset.candidateId;},true);}
   entries.push({row,node,types,km:towards(row,g.plan)?.km,index:index++,id,box,group:g,show:accepts(row,selection.time,selection.kind,types,events)});
   if(i%12===11){await new Promise(r=>setTimeout(r,0));if(!revision.current(token)||!g.current())return;}
  }
 }
 if(!revision.current(token))return;
 const advise=compactMode,items=new Map(advise?entries.map(e=>[e,recommendItem(e,labels)]):[]);
 // その時刻に入れないと確認できた施設は出さない。確かめられない施設は「ほかの候補」に残す。
 const usable=entries.filter(e=>items.get(e)?.opening?.state!=='closed'),shut=new Set(entries.filter(e=>!usable.includes(e)).map(e=>e.row.sourceEvidence?.sourceId)).size;
 const sorted=mergeEntries(usable,selection.sort);
 const picked=advise?globalThis.AstroNotesCandidateRecommend.choose(sorted.filter(e=>e.show).map(e=>items.get(e))).map(i=>i.entry):[];
 for(const e of sorted)e.recommended=picked.includes(e);
 const merged=[...picked,...sorted.filter(e=>!e.recommended)],chosen=new Set(merged.map(e=>e.node));
 for(const e of merged)previewGroups.set(e.row,{plan:e.group.plan,rows:membersOf(e).filter(m=>m.show!==false).map(m=>m.row)});
 const focused=list.contains(document.activeElement)?document.activeElement:null;
 for(const e of entries)if(!chosen.has(e.node))e.node.remove();
 // Remove orphaned nodes left by a source re-render or cancelled job.
 const {title,toggle:others}=groupHeads(picked.length,merged.filter(e=>e.show&&!e.recommended).length),heads=[title,others];
 for(const node of [...list.children])if(!chosen.has(node)&&!heads.includes(node))node.remove();
 let next=list.firstElementChild;const place=node=>{if(node===next)next=next.nextElementSibling;else list.insertBefore(node,next);};
 if(title)place(title);
 merged.forEach((e,i)=>{
  if(others&&i===picked.length)place(others);
  e.node.hidden=!e.show;e.node.style.display=e.show?'grid':'none';e.node.removeAttribute('data-candidate-folded');showArea(e.node,areaOf(e));
  if(advise){const item=items.get(e),{reason,caution}=globalThis.AstroNotesCandidateRecommend.advice(item,ports.bodyName?.(e.group.plan.body));
   showAdvice(e.node,(e.recommended?[['reason',reason],['caution',caution]]:item.opening?[['caution',caution]]:[]).filter(([,text])=>text));}
  place(e.node);
 });
 visibleEntries=merged.filter(e=>e.show);
 // A row chosen before (on the map, or before coming back) or holding the keyboard focus is never left inside the closed group.
 if(visibleEntries.some(e=>!e.recommended&&(e.node===focused||suspendedView?.scope===scope&&e.id===suspendedView.selectedId)))othersOpen=true;
 revealSelected();foldOthers();
 if(focused?.isConnected&&!focused.hidden&&document.activeElement!==focused)focused.focus({preventScroll:true});
visibleEntries.forEach((e,i)=>e.node.dataset.candidateNumber=String(i+1));
 if(!visibleEntries.some(e=>e.id===selectedId))selectedId=null;
 const allVisible=visibleEntries.length===merged.length,count=compactMode&&allVisible?`${merged.length}件`:`${visibleEntries.length} / ${merged.length}件を表示`;
 const message=[count,unknownTime?`出入り時刻を確認できない${unknownTime}件は時間帯の絞り込みから除外しています`:'',merged.length&&!labels.facilities?'種類データを読み込めない地点は種類未確認です':'',
  shut?`その時刻に入れない施設${shut}か所は除いています`:''].filter(Boolean).join('。')+(unknownTime||shut||merged.length&&!labels.facilities?'。':'');
 status.hidden=!merged.length;if(status.textContent!==message)status.textContent=message;
 if(compactMode){control.hidden=!merged.length;control.querySelector('#candidateResetFilters').hidden=!merged.length||!!visibleEntries.length;}
 const toggle=control.querySelector('#candidateMapToggle');toggle.disabled=!visibleEntries.length||typeof ports.createMapView!=='function';
 if(mapMode){if(!visibleEntries.length)showMap(false);else refreshMap();}updateHeaders();
 if(suspendedView?.scope===scope&&visibleEntries.length&&(!suspendedView.selectedId||entries.some(e=>e.id===suspendedView.selectedId))){const saved=suspendedView;suspendedView=null;selectedId=saved.selectedId;if(saved.mapMode)showMap(true);
 else requestAnimationFrame(()=>{if(scope===saved.scope&&control?.isConnected){const scroller=ports.getScroller?.()||control.closest('.sheet-body')||control.closest('[role=tabpanel]');if(scroller)scroller.scrollTop=saved.scrollTop;}});}
 // 利用時間で外した行も「届いた件数」には数える。戻った時のスクロール復元が、消えた行を待ち続けないため。
 ports.onRendered?.(visibleEntries.length+entries.length-usable.length);return visibleEntries.map(e=>e.row);
}
function unregister(box){const g=groups.get(box);if(g){for(const node of g.nodes)node.remove();groups.delete(box);}return apply();}
function register(box,rows,plan,current,nodes=null){
 // Registered results can resolve before the adapter's animation-frame mount.
 // Establish the same scope first so that the later mount cannot discard them.
 // The same panel the page mounts (ui.js): in 探す the results list sits under the tab panel's #recentCandidates.
 const tab=box.closest('[role=tabpanel]'),panel=box.closest('#recentCandidates')||tab?.querySelector('#recentCandidates')||tab;if(panel&&box.isConnected)mount(panel,plan);
 // A caller that keeps its buttons across updates passes them; only buttons it dropped leave the list.
 const own=nodes||[...box.children].filter(n=>n.tagName==='BUTTON'&&n.classList.contains('list-item')),keep=new Set(own);
 const previous=groups.get(box);if(previous)for(const node of previous.nodes)if(!keep.has(node))node.remove();
 groups.set(box,{rows,plan,current:typeof current==='function'?current:()=>true,nodes:own});
 box.querySelector('[data-candidate-headers]')?.remove();return apply();
}
function mapSelection(){return visibleEntries.find(e=>e.id===selectedId)||null;}
function chooseMap(id){if(!visibleEntries.some(e=>e.id===id&&currentEntry(e)))return;selectedId=id;refreshMap();}
function ensureMap(){
 if(!mapPanel){
  mapPanel=document.createElement('section');mapPanel.id='candidateMapPanel';mapPanel.hidden=true;mapPanel.setAttribute('aria-label','この日の候補地図');
  const note=document.createElement('p');note.className='tiny';note.dataset.candidateMapNote='';note.textContent='各ピンは、それぞれの時刻の候補です。';mapPanel.append(note);
  const wrap=document.createElement('div');wrap.className='mapwrap';Object.assign(wrap.style,{position:'relative',height:'min(55vh,480px)',minHeight:'280px',overflow:'hidden',borderRadius:'12px'});
  const canvas=document.createElement('canvas');canvas.id='candidateMapCanvas';canvas.setAttribute('aria-label','候補の位置。下の候補選択欄でも選べます。');Object.assign(canvas.style,{width:'100%',height:'100%',display:'block',touchAction:'none'});wrap.append(canvas);
  const zoom=document.createElement('div');zoom.className='mapzoom';const plus=button('＋',()=>{}),minus=button('−',()=>{});plus.id='candidateMapZoomIn';minus.id='candidateMapZoomOut';plus.setAttribute('aria-label','地図を拡大');minus.setAttribute('aria-label','地図を縮小');zoom.append(plus,minus);
  wrap.append(zoom);mapPanel.append(wrap);
  const card=document.createElement('div');card.id='candidateMapCard';mapPanel.append(card);
  const select=document.createElement('select');select.id='candidateMapChoice';select.setAttribute('aria-label','地図の候補');Object.assign(select.style,{width:'100%',fontSize:'16px',minHeight:'44px',marginTop:'12px'});select.onchange=()=>chooseMap(select.value);card.append(select);
  const detail=document.createElement('p');detail.id='candidateMapDetail';detail.className='tiny';detail.setAttribute('role','status');card.append(detail);
  const use=button('見え方を確認',()=>{const e=mapSelection();if(!currentEntry(e)){detail.textContent='条件が変わりました。一覧に戻って候補を確認してください。';return;}e.node.click();});use.id='candidateMapUse';card.append(use);
  const back=button('一覧に戻る',()=>{wrap._mapShell?.setWide(false);showMap(false);});back.hidden=true;card.append(back);
  new MutationObserver(()=>{const wide=wrap.classList.contains('sky-map-wide'),footer=wrap.querySelector('.shared-map-footer');back.hidden=!wide;if(wide&&footer){footer.hidden=false;if(card.parentNode!==footer)footer.append(card);}else if(card.parentNode!==mapPanel)mapPanel.append(card);
  }).observe(wrap,{attributes:true,attributeFilter:['class']});
 }
 mapPanel.querySelector('[data-candidate-map-note]').hidden=compactMode;
 if(mapPanel.parentNode!==control)control.append(mapPanel);
 if(!mapInstance){mapInstance=ports.createMapView({canvas:'candidateMapCanvas',zoomIn:'candidateMapZoomIn',zoomOut:'candidateMapZoomOut'});mapInstance.setOverlay(drawMap);mapInstance.onPick((_point,pixel)=>{
  const hits=visibleEntries.filter(currentEntry).map(e=>{const q=mapInstance.project(e.row.place.latitude,e.row.place.longitude);return {x:q[0],y:q[1],id:e.id};}).filter(h=>Math.hypot(h.x-pixel.x,h.y-pixel.y)<=24).sort((a,b)=>Math.hypot(a.x-pixel.x,a.y-pixel.y)-Math.hypot(b.x-pixel.x,b.y-pixel.y));
  if(!hits.length)return;const nearest=hits[0],cluster=hits.filter(h=>Math.hypot(h.x-nearest.x,h.y-nearest.y)<3),at=cluster.findIndex(h=>h.id===selectedId);chooseMap(cluster[(at+1)%cluster.length].id);
 });}
}
function showMap(on){
 if(!control)return false;if(on&&(!visibleEntries.length||typeof ports.createMapView!=='function'))return false;
 const scrollHost=ports.getScroller?.()||control.closest('[role=tabpanel]')||control.closest('dialog'),toggle=control.querySelector('#candidateMapToggle');
 if(on){mapScroll={node:scrollHost,top:scrollHost?.scrollTop||0};ensureMap();mapMode=true;mapPanel.hidden=false;toggle.setAttribute('aria-controls',mapPanel.id);setMapDisplay(true);mapFitPending=true;refreshMap();
 mapPanel.scrollIntoView?.({block:'nearest'});}
 else{const restoreFocus=compactMode&&mapPanel?.contains(document.activeElement);mapMode=false;if(mapPanel){mapPanel.querySelector('.mapwrap')?._mapShell?.setWide(false);mapPanel.hidden=true;}setMapDisplay(false);revealSelected();foldOthers();
 if(restoreFocus&&!toggle.disabled)toggle.focus({preventScroll:true});
 const saved=mapScroll,expected=scope;if(saved?.node)requestAnimationFrame(()=>{if(!mapMode&&scope===expected&&saved.node.isConnected)saved.node.scrollTop=saved.top;});}
 return true;
}
function refreshMap(){
 if(!mapMode||!mapInstance)return;
 if(!mapSelection())selectedId=visibleEntries[0]?.id??null;
 const select=mapPanel.querySelector('#candidateMapChoice'),signature=JSON.stringify(visibleEntries.map(e=>[e.id,e.row.place.name,e.row.event?.at]));
 if(select.dataset.signature!==signature){select.replaceChildren();visibleEntries.forEach((e,i)=>select.add(new Option(`${i+1}. ${e.row.place.name} ・ ${clockText(e.row.event?.at)}`,e.id)));select.dataset.signature=signature;}
 select.value=selectedId||'';const e=mapSelection();
 const detail=mapPanel.querySelector('#candidateMapDetail');if(e){const obs=e.row.assumedObserver,p=e.row.place,base=Number.isFinite(obs?.elevation)?obs.elevation:p.groundManualM??p.elevation,eye=Number.isFinite(obs?.eyeM)?obs.eyeM:p.standAglM??p.eyeHeightAGL;
 detail.textContent=[locationText(e.row),e.types.map(t=>names[t]).join('・'),clockText(e.row.event?.at),passageOf(e.row,e.group.plan),
  Number.isFinite(base)&&Number.isFinite(eye)?'撮影位置の標高 '+(base+eye).toFixed(1)+'m':'高さ未確認',...uncertainty(e.row)].filter(Boolean).join(' ・ ');}
 mapPanel.querySelector('#candidateMapUse').disabled=!currentEntry(e);
 if(mapFitPending){mapFitPending=false;const ps=visibleEntries.map(e=>e.row.place).filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));
 if(ps.length){const lat0=Math.min(...ps.map(p=>p.latitude)),lat1=Math.max(...ps.map(p=>p.latitude)),lon0=Math.min(...ps.map(p=>p.longitude)),lon1=Math.max(...ps.map(p=>p.longitude)),lat=(lat0+lat1)/2,lon=(lon0+lon1)/2,cv=mapPanel.querySelector('canvas'),dx=Math.max(.00001,(lon1-lon0)/360),
 dy=Math.max(.00001,(lat1-lat0)/(360*Math.cos(lat*Math.PI/180))),z=Math.min(17,Math.log2(Math.max(160,cv.clientWidth)*.7/(256*dx)),Math.log2(Math.max(200,cv.clientHeight)*.7/(256*dy)));mapInstance.open({latitude:lat,longitude:lon},z);}}
 mapInstance.redraw();
}
function drawMap(ctx,{project,width,height}){
 mapHits=[];if(!mapMode)return;const selected=mapSelection();
 ctx.save();ctx.font='600 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
 if(selected&&currentEntry(selected)){
  const p=selected.row.place,t=selected.group.plan.target;
  if(t&&Number.isFinite(t.latitude)&&Number.isFinite(t.longitude)){const a=project(p.latitude,p.longitude),b=project(t.latitude,t.longitude);ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.strokeStyle='#f4bb44';ctx.lineWidth=3;ctx.stroke();
   const top=64,off=b[0]<24||b[0]>width-24||b[1]<top||b[1]>height-24,origin=a[0]>=24&&a[0]<=width-24&&a[1]>=top&&a[1]<=height-24?a:[width/2,height/2],dx=b[0]-origin[0],dy=b[1]-origin[1],scale=off?Math.min(1,dx>0?(width-24-origin[0])/dx:dx<0?(24-origin[0])/dx:Infinity,
   dy>0?(height-24-origin[1])/dy:dy<0?(top-origin[1])/dy:Infinity):1,tx=off?origin[0]+dx*scale:b[0],ty=off?origin[1]+dy*scale:b[1];ctx.beginPath();ctx.arc(tx,ty,7,0,Math.PI*2);ctx.fillStyle='#bc7cff';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();ctx.fillStyle='#fff';
   ctx.strokeStyle='#222';ctx.lineWidth=4;let label=(off?'対象方向：':'')+(t.name||'対象');const maxLabelWidth=Math.max(20,width-20);if(ctx.measureText(label).width>maxLabelWidth){while(label.length&&ctx.measureText(label+'…').width>maxLabelWidth)label=label.slice(0,-1);label+='…';
   }const half=ctx.measureText(label).width/2+5,labelX=Math.max(half,Math.min(width-half,tx)),labelY=Math.max(14,Math.min(height-14,ty+(ty<84||ty>=a[1]?20:-20)));ctx.strokeText(label,labelX,labelY);ctx.fillText(label,labelX,labelY);
  }
 }
 visibleEntries.map((e,i)=>({e,i})).sort((a,b)=>Number(a.e.id===selectedId)-Number(b.e.id===selectedId)).forEach(({e,i})=>{if(!currentEntry(e))return;const p=e.row.place;if(!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude))return;const [x,y]=project(p.latitude,p.longitude);
 if(x<-24||x>width+24||y<-24||y>height+24)return;mapHits.push({x,y,id:e.id});ctx.beginPath();ctx.arc(x,y,e.id===selectedId?16:13,0,Math.PI*2);ctx.fillStyle=e.id===selectedId?'#176cc5':'#273b52';ctx.fill();ctx.lineWidth=e.id===selectedId?3:2;ctx.strokeStyle='#fff';ctx.stroke();ctx.fillStyle='#fff';
 ctx.fillText(String(i+1),x,y);});ctx.restore();
}
// Keep UI preferences and a valid return position, never old executable rows.
function suspend(){
 if(!control?.isConnected)return;
 const scroller=ports.getScroller?.()||control.closest('.sheet-body')||control.closest('[role=tabpanel]');
 suspendedView={scope,selectedId,mapMode,scrollTop:ports.getReturnScroll?.()??scroller?.scrollTop??0};
 if(compactMode)refinementOpen=control.querySelector('#candidateRefinement').open;
 if(mapPanel)mapPanel.querySelector('.mapwrap')?._mapShell?.setWide(false);
 revision.cancel();for(const g of groups.values())for(const node of g.nodes)node.remove();groups.clear();visibleEntries=[];mapHits=[];mapMode=false;if(mapPanel)mapPanel.hidden=true;control.remove();
}
function reset(){
 if(mapPanel){mapPanel.querySelector('.mapwrap')?._mapShell?.setWide(false);mapPanel.hidden=true;}
 revision.cancel();groups.clear();windows.clear();visibleEntries=[];selectedId=null;mapHits=[];mapMode=false;
 control?.remove();control=null;list=null;scope='';filterScope='';refinementOpen=false;othersOpen=null;mapScroll=null;suspendedView=null;
}
const api={mount,configure,renderRecorded,previewFor,contextKey,positionChoices,positionKey,positionPlace,candidateKey,registerRegistered:register,registerAdditional:register,unregister,apply,kinds,accepts,compare,inRecords,showMap,suspend,reset,
 countNewPlaces,fixedSurveyedInRecords,visibleRows:()=>visibleEntries.filter(currentEntry).map(e=>e.row)};
globalThis.AstroNotesCandidatePicker=api;
if(typeof module!=='undefined')module.exports={recordedEntries,recordedPlan,recordedRow,passageOf,uncertainty,candidateTimeText,positionChoices,membersOf,kinds,accepts,compare,candidateKey,mergeEntries,placePriority,areaOf,areaText,inRecords,countNewPlaces,fixedSurveyedInRecords};
})();
