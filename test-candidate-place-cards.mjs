import './astronotes-core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const require=createRequire(import.meta.url);for(const [f,n] of [['astro','Astro'],['terrain','Terrain'],['refraction','Refraction'],['atmosphere','Atmosphere'],['tower-models','TowerModels']]){const m=require('./astronotes-'+f+'.js');globalThis['AstroNotes'+n]||=m;}
const A=require('./astronotes-align.js'),B=require('./astronotes-bodies.js'),C=require('./src/features/candidates/place-cards.js'),{photographability}=require('./src/features/candidates/generic-evaluator.js'),Composition=require('./src/features/candidates/composition.js');
const target=A.targetById('skytree'),DAY=86400000,first=Date.parse('2027-01-01T00:00:00+09:00');
// 里見公園の公開済みの立ち位置。輪郭はこの検査で決める。
const observer={latitude:35.7468907,longitude:139.8987804,elevation:20.66,eyeM:1.5,surface:0,evidence:0},g=A.geometryFrom(observer,target,{eyeM:1.5});
const profile=Array.from({length:126},(_,n)=>[n*5,n*5+5,-6-n*.12,6+n*.12]);
const cards=(sky,{places=1,borderline=false,profiles=[profile],shape=0,settled=null}={})=>C.create({format:2,settled,preparedOn:'2026-12-28',target:{id:'skytree',latitude:target.latitude,longitude:target.longitude},profiles,surfaces:[null],evidence:[{kind:'osm'}],regions:1,
 places:Array.from({length:places},()=>({borderline,shape,sky:Array.from({length:61},(_,i)=>typeof sky==='function'?sky(i):sky),step:.05,azimuth:g.azimuth,angle:g.angle,distanceM:g.distanceKm*1000,
  row:{status:'model-visible',recommend:true,surfaceId:'s1',place:{name:'里見公園',latitude:observer.latitude,longitude:observer.longitude},quality:{visibility:'model-clear'},assumedObserver:observer}}))},{bodies:B,align:A,photographability});
// 今の計算の時間帯は2分30秒刻みの点の両端なので、本当の端はその1刻み外までありうる。
const STEP=150000;
// 許容の端の日は「不明」（null）になる。候補が出る日だけを見る時は hit を使う。
const hit=d=>!!d.r?.rows.length;
const days=(c,body,n=365)=>Array.from({length:n},(_,i)=>first+i*DAY).map(start=>({start,r:c.answer({body,start})}));

test('each place is judged with the shape it was measured with',()=>{
 // 同じ場所でも、右へ60m寄った形なら重なる時刻がずれる。
 const moved=profile.map(([a,b,l,r])=>[a,b,l+60,r+60]),at=options=>days(cards(-600,options),'sun').filter(hit).flatMap(d=>d.r.rows.map(r=>r.event.at));
 const first=at({profiles:[profile,moved],shape:0}),second=at({profiles:[profile,moved],shape:1});
 assert.deepEqual(first,at({}));assert.ok(first.length&&second.length);assert.notDeepEqual(first,second);
});
// 道具（tools/build-candidate-places.cjs）が画面の中で測る形を、画面と同じ輪郭と突き合わせる。
const tool=readFileSync(new URL('./tools/build-candidate-places.cjs',import.meta.url),'utf8'),part=(from,to)=>{const a=tool.indexOf(from),b=tool.indexOf(to,a);assert(a>=0&&b>a,from);return tool.slice(a,b);};
const shapeTools=()=>vm.runInThisContext('(()=>{'+part('async function shapesOf(','// 4. カードが')+'return {shapesOf,shareShapes,mergeSpans};})()');
test('the stored shape agrees with the outline the search draws, above the anchor as well',async()=>{
 const {shapesOf,shareShapes}=shapeTools(),D=Math.PI/180;
 for(const id of ['tocho-building','skytree','tokyotower','cinderella']){
  const t=A.targetById(id),places=[];for(const km of [2.2,6,14,30])for(let n=0;n<6;n++)places.push({latitude:t.latitude+km/111.2*Math.cos(n*60*D+km),longitude:t.longitude+km/90.4*Math.sin(n*60*D+km),elevation:20,eyeM:1.5});
  // 建物の立体データは遅れて届く。届く前の輪郭は仮の箱。
  let ready=false;globalThis.AstroNotesAlign={...A,towerOutline:(...q)=>ready?A.towerOutline(...q):{polygons:[[[0,0],[1,0],[1,1]]]}};globalThis.__places={loadModel:async()=>{await new Promise(r=>setTimeout(r,20));ready=true;}};
  const measured=await shapesOf([id,places]),{profiles,of}=shareShapes(measured);delete globalThis.__places;delete globalThis.AstroNotesAlign;let inside=0,outside=0,extra=0;
  places.forEach((o,i)=>{
   const g=A.geometryFrom(o,t,{eyeM:1.5}),project=A.viewProjector(g.azimuth,g.angle),u=A.towerOutline(o,t,{eyeM:1.5,ringsOnly:true}),rings=(u.polygons||[u.points]).map(r=>r.map(p=>project(p[0],p[1])));
   const within=([x,y])=>rings.some(r=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const [a,b]=r[i],[d,e]=r[j];if(b>y!==e>y&&x<(d-a)*(y-b)/(e-b)+a)c=!c;}return c;});
   const card=C.open({azimuth:g.azimuth,angle:g.angle,distanceM:g.distanceKm*1000,sky:[],row:{assumedObserver:o}},profiles[of[i]],A),xs=rings.flat().map(p=>p[0]),ys=rings.flat().map(p=>p[1]),x0=Math.min(card.bounds.minX,...xs)-.1,x1=Math.max(card.bounds.maxX,...xs)+.1,y0=Math.min(card.bounds.minY,...ys)-.1,y1=Math.max(card.bounds.maxY,...ys)+.1;
   // 本当の輪郭までの距離。使う側の余裕（SHAPE_DEG）を超えて外へ広がってはいけない。
   const reach=([x,y])=>{let d=Infinity;for(const r of rings)for(let i=0,j=r.length-1;i<r.length;j=i++){const [a,b]=r[j],u=r[i][0]-a,v=r[i][1]-b,t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v||1)));d=Math.min(d,Math.hypot(a+u*t-x,b+v*t-y));}return d;};
   for(let k=0;k<400;k++){const q=[x0+(x1-x0)*((k*.618034)%1),y0+(y1-y0)*(k/400)],off=C.distanceTo(card,q);
    if(within(q)){inside++;assert(off<.025,id+' '+i+' 中の点が形の外 '+off);}else if(off>.025)outside++;else if(off<1e-9){extra++;assert(reach(q)<.025,id+' '+i+' 外の点が形の中 '+reach(q));}}
  });
  assert(inside>1000&&outside>1000,id+' '+inside+' '+outside);
 }
});
test('a shape is shared only when the stored one matches, however its parts are joined',()=>{
 const {shareShapes}=shapeTools(),raw=(near,spans)=>({slice:5,near,slices:[[0,spans]]});
 // 近い場所の2つに分かれた形を、間の埋まった形の場所へ使い回さない。
 const {of,profiles}=shareShapes([raw(.5,[[0,2,0,20],[3,5,21,40]]),raw(.6,[[0,5,0,40]]),raw(.5,[[0,2,0.2,20],[3,5,21,40.3]])]);
 assert.notEqual(of[0],of[1]);assert.equal(of[0],of[2]);assert.equal(profiles.length,2);
 // 上下にずれて並ぶ2つを、続いた1つの形とはみなさない（右側の上端が2m欠ける）。細い隙間だけなら使い回す。
 const at=(...shapes)=>new Set(shareShapes(shapes).of).size;
 assert.equal(at(raw(1,[[1,3,0,4],[2,4,5.5,9]]),raw(1.01,[[0,4,0,9]])),2);assert.equal(at(raw(1,[[0,4,0,4],[0,4,5.5,9]]),raw(1.01,[[0,4,0,9]])),1);
 assert.equal(at(raw(1,[[0,4,0,4]]),raw(1.01,[[0,4,0,4],[0,4,20,20]])),2);
 // 高さの違う2つを1つの四角にまとめて、間の空いた所まで形で埋めない。
 assert.equal(shareShapes([raw(.6,[[0,1,0,2],[4,5,2.5,4]])]).profiles[0].length,2);
 // 上下に続く同じ幅は1つの四角で配る。
 assert.deepEqual(shareShapes([{slice:5,near:.5,slices:[[0,[[0,5,0,4]]],[1,[[5,10,0,4]]],[2,[[10,15,0,9]]]]}]).profiles[0],[[0,10,0,4],[10,15,0,9]]);
});
test('the sun returns to one place in two runs of days a year, on the days the full solver finds',async()=>{
 const all=days(cards(-600),'sun'),hits=all.filter(hit);let runs=0,unsure=0;all.forEach((d,i)=>{if(hit(d)&&!(all[i-1]&&hit(all[i-1])))runs++;});assert.equal(runs,2);
 for(const {start,r} of all.filter((d,i)=>i%6===0||hit(d)||!d.r)){
  const plan={body:'sun',target,partId:'__whole',limb:'center',matchMode:'near',timeSpec:{kind:'day',at:start,timezone:'Asia/Tokyo'},at:start},solved=await Composition.opportunities(plan,{...observer},{align:A,bodies:B,yieldTask:async()=>{}});
  // 不明の日は、解けても解けなくてもよいが、許容の端にいる時だけ。
  if(!r){unsure++;continue;}
  assert.equal(!!r.rows.length,!!solved.solutions.length,new Date(start).toISOString());
  if(r.rows.length){const e=r.rows[0].event,o=solved.solutions[0].event;assert(e.at>=o.timeInterval[0]-STEP&&e.at<=o.timeInterval[1]+STEP,new Date(e.at).toISOString());assert(Math.abs(e.toleranceAngleDeg-o.toleranceAngleDeg)<.001);assert.deepEqual(Object.keys(e).sort(),Object.keys(o).sort());}
 }
 assert(hits.length>10&&hits.length<60);assert(unsure<=4,'不明の日 '+unsure);
});
test('buildings above the path hide it, and an unread or borderline sky is left to the full search',()=>{
 const seen=days(cards(-600),'sun').filter(hit).map(d=>d.start),at=start=>c=>c.answer({body:'sun',start});
 for(const start of seen.slice(3,-3)){
  assert.deepEqual(at(start)(cards(C.BLOCKED)).rows,[]);
  assert.equal(at(start)(cards(null)),null);
 }
 // 太陽の上の点のすぐ下に輪郭がある日は、確かとも無いとも言わない。
 let borderline=0;for(const start of seen)for(let sky=0;sky<8000;sky+=40)if(at(start)(cards(sky))===null){borderline++;break;}
 assert(borderline>0);
});
test('one narrow gap between buildings is not taken as a sure view',()=>{
 const start=days(cards(-600),'sun').find(d=>d.r?.rows[0]?.event.intersects).start;
 for(let gap=0;gap<61;gap++){const r=cards(i=>i===gap?-600:C.BLOCKED).answer({body:'sun',start});assert(!r?.rows.length);}
});
test('a body just under the outline is unsure within the shape error, and plainly outside it is no overlap',()=>{
 // 向きと高さをそのまま度で返す仮の投影と、対象の真下で一番高くなる仮の天体。四角い形の下端は基準点の1°下。
 const flat={viewProjector:(az,al)=>(a,h)=>[a-az,h-al],viewUnprojector:(az,al)=>(x,y)=>[az+x,al+y]},at0=first+DAY/2;
 const ask=(down,sky=-600,shape=[[0,1,-1,1]],still=0)=>{const D=Math.PI/180,place={azimuth:180,angle:10,distanceM:1000,shape:0,step:.05,sky:Array(61).fill(sky),row:{place:{},quality:{},assumedObserver:{...observer}}};
  const file={format:2,target:{latitude:target.latitude,longitude:target.longitude},profiles:[shape.map(r=>r.map(v=>v*1000*D))],surfaces:[null],evidence:[null],places:[place]};
  const bodies={state:(_b,at)=>{const t=at-at0,away=Math.max(0,Math.abs(t)-still);return {azimuth:180+Math.sign(t)*away/240000,apparentAltitude:9-down-away/120000-(still&&away?3:0),angularRadius:.3};}};
  return C.create(file,{bodies,align:flat,photographability}).answer({body:'sun',start:first});};
 assert.equal(ask(.29).rows.length,1);assert.equal(ask(.301),null);assert.equal(ask(.32),null);assert.deepEqual(ask(.4).rows,[]);assert.deepEqual(ask(.301,C.BLOCKED).rows,[]);
 // 真上が一番近くても、少しだけ遠い横の部分が誤差しだいで先に重なる（真上0.340°・横0.345°）。
 const beside=[[0,1,-1,1],[1.1,1.6,.345,.6]],still=300000;assert.equal(ask(.34,-600,beside,still),null);assert.deepEqual(ask(.34,-600,[beside[0]],still).rows,[]);
});
test('one open point is not a sure view, two points in different directions are',()=>{
 // 判定そのもの: 形の右横にいる天体で、右の1点だけ・同じ方位の上下2点・方位の違う2点を順に開ける。
 const flat={viewProjector:(az,al)=>(a,h)=>[a-az,h-al],viewUnprojector:(az,al)=>(x,y)=>[az+x,al+y]},card=(open,profile=[[-900,900,-900,-890]])=>C.open({azimuth:180,angle:10,distanceM:1000*180/Math.PI,step:.05,sky:Array.from({length:61},(_,i)=>open(i-30)?-600:C.BLOCKED),row:{assumedObserver:observer}},profile,flat);
 const state={azimuth:180,apparentAltitude:10,angularRadius:.3},sees=(...columns)=>C.sees(card(i=>columns.some(c=>Math.abs(i*.05-c)<=.101)),{state},flat);
 assert.equal(sees(),0);assert.equal(sees(.27),1);assert.equal(sees(0),1);assert.equal(sees(-.27,.27),2);assert.equal(sees(0,.27),2);
 // 開いた4方位で確かと言えるのは真ん中の1刻み(0.05°)だけ。天体の見る点は一番近くても0.07°離れているので、2点は入らない。
 const start=days(cards(-600),'sun').find(d=>d.r?.rows[0]?.event.intersects).start,sure=width=>{let n=0;for(let from=0;from<61-width;from++)if(cards(i=>i>=from&&i<from+width?-600:C.BLOCKED).answer({body:'sun',start})?.rows.length)n++;return n;};
 assert.equal(sure(4),0);assert(sure(12)>0);
});
test('the moon is found on every day the full solver finds it, through a year of midnights and both passes',async()=>{
 const c=cards(-600);
 for(const {start,r} of days(c,'moon').filter((d,i)=>i%5===0||hit(d)||!d.r)){
  const plan={body:'moon',target,partId:'__whole',limb:'center',matchMode:'near',timeSpec:{kind:'day',at:start,timezone:'Asia/Tokyo'},at:start},solved=await Composition.opportunities(plan,{...observer},{align:A,bodies:B,yieldTask:async()=>{}});
  if(!r)continue;if(solved.solutions.length)assert(r.rows.length>=1,new Date(start).toISOString());
  for(const row of r.rows)assert(row.event.at>=start&&row.event.at<start+DAY);
 }
});
test('a place that is hidden, out of the measured range or only ever borderline is told apart from one with no overlap',()=>{
 const start=days(cards(-600),'sun').find(d=>d.r?.rows[0]?.event.intersects).start,q={body:'sun',start};
 const hidden=cards(C.BLOCKED).answer(q);assert.equal(hidden.counts.blocked,1);assert.equal(hidden.counts.noOverlap,0);
 const file={places:2},none=cards(-600,file).answer({body:'sun',start:Date.parse('2027-07-01T00:00:00+09:00')});assert.equal(none.counts.noOverlap,2);assert.equal(none.counts.blocked,0);
 assert.equal(cards(-600,{borderline:true}).answer(q),null);
});
test('refused rows are counted by their reason, and the row carries the values of its own time',()=>{
 const start=days(cards(-600),'moon').find(hit).start,open=cards(-600),r=open.answer({body:'moon',start}),[row]=r.rows;
 assert(row.event.at>=start&&row.event.at<start+DAY);assert.equal(row.place.id,row.id);assert(row.id.startsWith('s1:35.7468907:139.8987804:20.66:'));assert.deepEqual(row.sourceEvidence,{kind:'osm'});assert.equal(r.canContinue,false);
 const refused=open.answer({body:'moon',start,accept:()=>'facilityClosed'});assert.equal(refused.rows.length,0);assert.equal(refused.counts.facilityClosed,1);
 // 最初に選ぶ時刻に入れなくても、同じ重なりの中の入れる時刻があれば、その時刻で出す。
 const [from,to]=row.event.timeInterval,opens=to-30000;assert(to-from>=60000&&row.event.at<opens);
 const later=open.answer({body:'moon',start,accept:q=>q.event.at>=opens||'facilityClosed'});assert.equal(later.rows.length,1);assert(later.rows[0].event.at>=opens&&later.rows[0].event.at<=to);assert.equal(later.counts.facilityClosed,undefined);assert.equal(later.counts.shown,1);
 assert.equal(C.create({format:9},{}),null);
});
test('a day left to doubtful places is answered with what was checked beforehand, and only then',()=>{
 const seen=days(cards(-600),'sun').find(d=>d.r?.rows[0]?.event.intersects),start=seen.start,at=(seen.r.rows[0].event.at-start)/1000,n=20;
 const on=(day,extra={})=>({settled:{first:start-n*DAY,moon:{},sun:{[n]:day}},...extra}),ask=(settled,q={})=>cards(null,settled).answer({body:'sun',start,...q});
 let asked=null;assert.equal(ask({places:2},{onDoubt:d=>{asked=d;}}),null);assert.deepEqual(asked,[0,1]);
 // 候補あり: 確かめた時刻の候補を、その時刻の値で出す。
 const hit=ask(on({doubtful:[0,1],unverified:1,hits:[[1,at,at-60,at+60]]},{places:2}));
 assert.equal(hit.rows.length,1);assert.equal(hit.rows[0].event.at,start+at*1000);assert.deepEqual(hit.rows[0].event.timeInterval,[start+(at-60)*1000,start+(at+60)*1000]);assert.equal(hit.counts.shown,1);assert.equal(hit.counts.unverified,1);assert.equal(hit.counts.blocked,0);
 // 同じ場所が1日に2回重なっても、場所は1つと数える。
 const twice=ask(on({doubtful:[0],unverified:0,hits:[[0,at,at,at],[0,at+60,at+60,at+60]]}));assert.equal(twice.rows.length,2);assert.equal(twice.counts.shown,1);assert.equal(twice.counts.noOverlap,0);
 // 候補なし: 遮られると確かめた場所として数え、0件と答える。
 const none=ask(on({doubtful:[0],unverified:0,hits:[]}));assert.deepEqual(none.rows,[]);assert.equal(none.counts.blocked,1);assert.equal(none.counts.unverified,0);
 // 確かめていない場所が混じる日、確かめていない日と天体、入れない時刻の候補は、今までの検索へ回す。
 assert.equal(ask(on({doubtful:[0],unverified:0,hits:[]},{places:2})),null);
 assert.equal(ask({settled:{first:start,moon:{},sun:{1:{doubtful:[0],unverified:0,hits:[]}}}}),null);
 assert.equal(ask(on({doubtful:[0],unverified:0,hits:[[0,at,at,at]]}),{accept:()=>'facilityClosed'}),null);
});
