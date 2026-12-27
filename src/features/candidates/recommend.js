/* 候補のおすすめ（上位3件）と施設の利用時間。画面・通信・保存に触れない計算だけを持つ。
 * 2026-12-27 ユーザー「おすすめ3件の表示と営業時間の調査を進めて」。
 * 設計: Vault ドメイン/開発/AstroNotes/成果物/20261227_候補探索のおすすめ設計/00_設計.md */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AstroNotesCandidateRecommend=api;})(globalThis,function(){
'use strict';
const Core=globalThis.AstroNotes||(()=>{throw Error('astronotes-core.js must load first');})(),DAY=86400000;
const finite=Number.isFinite,clamp=x=>Math.max(0,Math.min(1,x));
// ---- 施設の利用時間（data/candidate-facility-hours.json）。答えは open / closed / unknown の3つ。
const iso=t=>new Date(t).toISOString().slice(0,10),stamp=d=>Date.parse(d+'T00:00:00Z'),plus=(d,n)=>iso(stamp(d)+n*DAY);
const weekday=d=>new Date(stamp(d)).getUTCDay(),month=d=>Number(d.slice(5,7)),nth=d=>Math.ceil(Number(d.slice(8))/7);
const minutes=text=>Number(text.slice(0,2))*60+Number(text.slice(3));
const NAMES=['sun','mon','tue','wed','thu','fri','sat'];
// 祝日表に無い年は null（分からない）。
const holiday=(d,calendar)=>calendar?.years?.includes(Number(d.slice(0,4)))?calendar.dates.includes(d):null;
// 期間は YYYY-MM-DD か、毎年くり返す MM-DD（年をまたいでよい）。
function inRange(d,{from,to}){
 if(from.length===10)return d>=from&&d<=to;
 const x=d.slice(5);return from<=to?x>=from&&x<=to:x>=from||x<=to;
}
// 定期の休み。祝日に当たると後ろへずれる施設は、前の週の定休日までさかのぼって確かめる。
function regularlyClosed(d,rule,calendar){
 let unknown=false;
 for(let back=0;back<=7;back++){
  const base=plus(d,-back);
  if(weekday(base)!==rule.weekday||rule.weeks&&!rule.weeks.includes(nth(base))||rule.months&&!rule.months.includes(month(base)))continue;
  if(!rule.onHoliday){if(back===0)return true;continue;}
  let off=base,known=holiday(base,calendar);
  if(known&&rule.onHoliday==='next-day')off=plus(base,1);
  else if(rule.onHoliday==='next-weekday')while(known||known===false&&[0,6].includes(weekday(off))){off=plus(off,1);known=holiday(off,calendar);}
  // 祝日か分からない日に当たると、どこまでずれるか決められない。
  if(known===null)unknown=true;else if(off===d)return true;
 }
 return unknown?null:false;
}
function dayMatches(d,token,isHoliday,eve){
 const w=weekday(d),set=/^(\d)(?:st|nd|rd|th)-(\w+)$/.exec(token);
 if(set)return NAMES[w]===set[2]&&nth(d)===Number(set[1]);
 if(token.startsWith('last-'))return NAMES[w]===token.slice(5)&&month(plus(d,7))!==month(d);
 if(token==='holiday')return isHoliday;if(token==='holiday-eve')return eve;
 if(token==='weekday')return w>0&&w<6&&!isHoliday;
 return NAMES[w]===token;
}
function hoursOn(d,facility,calendar){
 const own=holiday(d,calendar),next=holiday(plus(d,1),calendar);
 const pick=assumed=>facility.hours.find(h=>(!h.months||h.months.includes(month(d)))&&(!h.days||h.days.some(t=>dayMatches(d,t,own??assumed,next??assumed))))||null;
 const hours=pick(false);return own!==null&&next!==null||pick(true)===hours?hours:{unknown:true};
}
function onDay(d,facility,calendar,validDays){
 if(facility.status!=='confirmed'||Math.abs(stamp(d)-stamp(facility.checkedOn))>validDays*DAY)return {unknown:true};
 const special=facility.special?.find(s=>s.date===d);if(special)return special;
 if(facility.closed?.some(r=>inRange(d,r)))return null;
 const vague=facility.uncertain?.find(r=>inRange(d,r));if(vague)return {unknown:true,note:vague.note};
 const off=(facility.closedRules||[]).map(r=>regularlyClosed(d,r,calendar));
 if(off.includes(true))return null;if(off.includes(null))return {unknown:true};
 return hoursOn(d,facility,calendar);
}
function openAt(facility,at,{calendar=null,validDays=365}={}){
 if(!facility||!finite(at))return {state:'unknown'};
 const hours=onDay(Core.Jst.date(at),facility,calendar,validDays);
 if(!hours)return {state:'closed'};if(hours.unknown)return {state:'unknown',note:hours.note||''};
 const minute=Math.floor((at-Core.Jst.dayStart(at))/60000);
 return {state:minute>=minutes(hours.open)&&minute<minutes(hours.close)?'open':'closed',hours};
}
// 候補の地点が施設なら、その記録とその時刻の答え。施設でなければ opening は null。
// 記録を読めない間は、床の高い地点（展望室・橋の歩道など）をまとめて「要確認」にする。
function facilityOf(row,{hours=null,calendar=null}={}){
 const e=row.sourceEvidence,id=e?.kind==='surveyed-viewpoint'?e.sourceId:null,facility=id&&hours?.facilities?.find(f=>f.id===id)||null;
 const indoors=!!facility||!hours&&!!id&&(e.heightM>3||e.reference==='height-above-stated-floor');
 return {facility,opening:indoors?openAt(facility,row.event?.at,{calendar,validDays:hours?.validDays}):null};
}
const TRIPOD={ok:'三脚可',no:'三脚不可',conditional:'三脚は条件あり'};
// 入場の締切を過ぎた時刻でも、先に入っていれば閉館まで撮れる。締切を必ず添える。
function facilityText(facility,opening){
 if(opening.state!=='open')return '利用時間は要確認'+(opening.note?'（'+opening.note+'）':'');
 const {close,lastEntry}=opening.hours;
 return [close.replace(/^0/,'')+'まで'+(lastEntry?'（入場'+lastEntry.replace(/^0/,'')+'まで）':''),facility.admission==='paid'?'有料':'',(TRIPOD[facility.tripod]||'三脚は要確認')+(facility.tripodNote?'（'+facility.tripodNote+'）':'')].filter(Boolean).join('・');
}
// ---- 最寄り駅（data/candidate-stations.json）。収録範囲の外の駅の方が近いかもしれない地点は「分からない」。
function nearestStation(place,data){
 if(!Core.Geo.hasLatLon(place)||!Array.isArray(data?.stations)||!Array.isArray(data.bbox))return null;
 const cos=Math.cos(place.latitude*Math.PI/180),km=111.195,[west,south,east,north]=data.bbox;
 const edge=Math.min((place.longitude-west)*cos,(east-place.longitude)*cos,place.latitude-south,north-place.latitude)*km;
 let best=null,least=Infinity;
 for(const s of data.stations){const x=(s[1]-place.longitude)*cos,y=s[0]-place.latitude,d=x*x+y*y;if(d<least){least=d;best=s;}}
 const distance=Math.sqrt(least)*km;return best&&distance<=edge?{name:best[2],km:distance}:null;
}
// ---- 狙う構図。2026-12-27 ユーザーの見本は約26km先のスカイツリー（見上げ約1.4°）の先端に大きな月が重なる写真。
// 天体の見かけの大きさは変わらないので、離れて対象の見上げ角が小さいほど、天体が対象に対して大きく写る。
const FAR_DEG=6,CLOSE_DEG=12,LARGE_DEG=4;
// 既定で探す距離の下限（m）。塔・建物の全高を見上げる角が FAR_DEG になる距離。山と高さの分からない対象は下限なし。
function farMinM(target,mountain){
 if(mountain||!finite(target?.groundM)||!Array.isArray(target.parts))return 0;
 const top=Math.max(...target.parts.map(p=>p.m).filter(finite)),height=top-target.groundM;
 return finite(height)&&height>0?Math.round(height/Math.tan(FAR_DEG*Math.PI/180)/500)*500:0;
}
// ---- 採点。見上げる角度35（低いほど上）・見える割合20・背景20・行きやすさ15・根拠10（撮れると確認済みの地点が上）。欠けた項目は中間の点。
const walkMinutes=km=>km*1.3*1000/80;
// 山は裾野が隠れるのが普通（62km先の富士山で見える割合1%）なので、見える割合を順位にも足切りにも使わない。
function parts({row,station,mountain,closeWanted}){
 const c=row.quality?.composition||{},angle=row.quality?.targetAngleDeg,surveyed=!!row.quality?.surveyed;
 return {seen:!mountain&&finite(c.visibleFraction)?clamp(c.visibleFraction):.5,access:station?clamp((30-walkMinutes(station.km))/25):.5,
  angle:finite(angle)&&!closeWanted?clamp((CLOSE_DEG-angle)/(CLOSE_DEG-2)):.5,sky:finite(c.cleanSky)?clamp(c.cleanSky):.5,basis:surveyed?1:.6};
}
// 2026-12-27 ユーザー「反対側の河川敷の方が見晴らし良くない?」: 川を挟んで対象を見る岸は、川幅の分だけ手前が開ける。
// 1=川越しに見る岸、-1=対象と同じ側の岸、0=狭い川・川に沿って見る向き（30°以内。旧中川からのスカイツリーなど）・分からない。
const WIDE_RIVER_M=50;
function acrossRiver(row,position,target){
 const bank=row.sourceEvidence?.riverBank;if(!(bank?.widthM>=WIDE_RIVER_M)||!Core.Geo.hasLatLon(position)||!Core.Geo.hasLatLon(target))return 0;
 const [a,b]=bank.axis,c=Math.cos(position.latitude*Math.PI/180),ux=(b[0]-a[0])*c,uy=b[1]-a[1],vx=(target.longitude-position.longitude)*c,vy=target.latitude-position.latitude;
 const turn=(ux*vy-uy*vx)/(Math.hypot(ux,uy)*Math.hypot(vx,vy));if(!(Math.abs(turn)>=.5))return 0;
 if(Math.sign(turn)===bank.side)return -1;
 // 川の方を向いていても、対象が川の手前にあれば川越しではない。
 const beyond=ux*(target.latitude-a[1])-uy*(target.longitude-a[0])*c;return Math.sign(beyond)===-bank.side?1:0;
}
const scoreOf=p=>35*p.angle+20*p.seen+20*p.sky+15*p.access+10*p.basis;
const band=km=>km<1?0:km<5?1:km<15?2:3;
const LEAST_SEEN=1/3,NEAR_KM=1,LOW_DEG=3;
// 上位に出してよい候補か。外した候補も一覧の「ほかの候補」には残る。
function eligible({row,opening,mountain}){
 const q=row.quality||{};
 if(q.visibility==='unknown'||['unfavorable','unknown'].includes(q.photographyClass)||row.frame?.status==='unknown')return false;
 if(!mountain&&finite(q.composition?.visibleFraction)&&q.composition.visibleFraction<LEAST_SEEN)return false;
 return !opening||opening.state==='open';
}
// items: {row, km(対象まで), position, station, opening, mountain(対象が山か), closeWanted(近くから見上げる指定か)}。似た場所と同じ距離帯を続けて選ばない。
function choose(items,count=3){
 const able=items.filter(eligible),distant=able.filter(i=>i.closeWanted||i.mountain||!(i.row.quality?.targetAngleDeg>CLOSE_DEG));
 // 足元から見上げる候補は、離れた候補が1つも無い時だけおすすめにする。
 const pool=(distant.length?distant:able).map(item=>({item,score:scoreOf(parts(item))-(item.row.quality?.photographyClass==='conditional'?20:0)-(item.row.quality?.upperTower?.nearTrees?10:0)+10*(item.across||0)})),chosen=[];
 // 同点は時刻・座標の順。一覧の並べ替えでおすすめの順番が変わらないようにする。
 const place=p=>[p.item.row.event?.at||0,p.item.position?.latitude||0,p.item.position?.longitude||0];
 pool.sort((a,b)=>{const p=place(a),q=place(b),i=p.findIndex((v,k)=>v!==q[k]);return i<0?0:p[i]-q[i];});
 while(pool.length&&chosen.length<count){
  let best=null,most=-Infinity;
  for(const p of pool){
   const near=chosen.some(c=>Core.Geo.hasLatLon(c.position)&&Core.Geo.hasLatLon(p.item.position)&&separation(c.position,p.item.position)<NEAR_KM);if(near)continue;
   const same=finite(p.item.km)?chosen.filter(c=>finite(c.km)&&band(c.km)===band(p.item.km)).length:0,value=p.score-8*same;
   if(value>most){most=value;best=p;}
  }
  if(!best)break;chosen.push(best.item);pool.splice(pool.indexOf(best),1);
 }
 return chosen;
}
const separation=(a,b)=>Core.Geo.bearingM(a,b).m/1000;
const roughly=km=>km<.95?Math.max(100,Math.round(km*10)*100)+'m':km.toFixed(1)+'km';
// 理由は1つ、注意も1つ。点数は出さない。徒歩の分数は道のりを測っていないので言わない。
function advice(item,bodyName=''){
 const {row,station,opening,facility,km}=item,p=parts(item),angle=row.quality?.targetAngleDeg,altitude=row.event?.altitude;
 const access=station?station.name.replace(/駅$/,'')+'駅から直線で約'+roughly(station.km):'';
 const large=!item.mountain&&['月','太陽'].includes(bodyName)&&finite(angle)&&angle<=LARGE_DEG;
 const reason=item.across>0?(large?bodyName+'が大きく写る距離・':'')+'川越しで手前が開けている':large?bodyName+'が対象に対して大きく写る距離'+(station&&station.km<=1?'・'+access:''):station&&station.km<=1?access+(finite(km)&&km<1.5?'・対象が大きく写る':''):p.seen>=.9?'対象のほぼ全体を見通せる見込み':row.quality?.surveyed?'対象が見えると調べてある場所'
  :p.sky>=.75?'対象の横がすっきり開けている':finite(angle)&&angle<=15?'見上げずに撮れる角度':station&&station.km<=3?access:!item.mountain&&row.quality?.composition?.visibleFraction>=.5?'対象の半分以上を見通せる見込み':'天体と重なり、見通しを計算で確かめた場所';
 const clock=finite(row.event?.at)?Math.floor((row.event.at-Core.Jst.dayStart(row.event.at))/60000):NaN;
 const caution=opening?facilityText(facility,opening):clock>=30&&clock<270?'深夜・早朝。電車のない時間かもしれません':finite(altitude)&&altitude<LOW_DEG?(bodyName||'天体')+'が低く、雲や霞に弱い'
  :station&&station.km>3?'駅から遠い（直線で約'+roughly(station.km)+'）':finite(angle)&&angle>45?'大きく見上げる角度':'';
 return {reason,caution};
}
return {farMinM,acrossRiver,openAt,facilityOf,facilityText,nearestStation,choose,eligible,advice};
});
