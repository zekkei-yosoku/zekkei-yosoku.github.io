(function(g){
'use strict';
const T=g.AstroNotesHomeTime||(typeof require==='function'?require('./astronotes-home-time.js'):null),NS='http://www.w3.org/2000/svg',view={body:'moon',minute:null,day:null,wallMinute:null,manual:false,live:true,pick:true};
// 2026-10-20 ユーザー「空を辿るが自動で太陽と月で切り替わるのがいらない」：昼夜で天体を選ぶのはホームを開いたとき（と自動の設定を入れたとき）の1回だけ。
// 時刻のバー・15秒ごとの更新・日付の変更では切り替えない
const AUTO_KEY='sorami.homeAutoBody';let timer=null,active=null;
function getAuto(){try{return g.localStorage?.getItem(AUTO_KEY)!=='false';}catch{return true;}}
function setAuto(value){try{g.localStorage.setItem(AUTO_KEY,String(!!value));}catch{return false;}view.manual=false;view.pick=true;active?.render();return true;}
function stop(){if(timer!==null)clearInterval(timer);timer=null;active=null;}
function enter(){view.manual=false;view.pick=true;if(view.live){view.day=null;view.minute=null;view.wallMinute=null;}return view.live;}
// 2026-10-20 ユーザー「月を見てて今日を押すと太陽に移る。月を見てるんだから月でしょ。ここまで自動化しないで」：今日は日時だけ戻し、見ている天体はそのまま（自動切替を止める）
function today(){view.manual=true;view.live=true;view.minute=null;view.day=null;view.wallMinute=null;}
function preferredBody(at,p,astro){try{const h=astro.sun(at,{latitude:p.latitude,longitude:p.longitude,elevation:0}).upperLimbAltitude;return Number.isFinite(h)?h>=0?'sun':'moon':null;}catch{return null;}}
// 出入り・薄明・月相などの「起きる時刻」は eventTime（分に四捨五入）。今の時刻（バー・グラフの縦線）は time のまま
const date=T.date,time=T.time,eventTime=T.timeRounded,num=v=>Number.isFinite(v)?v.toFixed(1):'—',NAMES={sun:'太陽',moon:'月',venus:'金星'};
// 金星はまず試用版だけに出す。本番へ出すときは条件を外す
const bodyTabs=()=>[['sun','太陽','☀'],['moon','月','☾'],...(/\/trial\//.test(g.location?.pathname||'')?[['venus','金星','♀\uFE0E']]:[])];
// 金星の輝いている側の向き。見ている方向の真上から時計回りの角度
function limbAngle(body,sun){const rad=Math.PI/180,vec=s=>{const a=s.geometricAltitude*rad,z=s.azimuth*rad;return[Math.cos(a)*Math.sin(z),Math.cos(a)*Math.cos(z),Math.sin(a)];
},f=vec(body),l=vec(sun),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],up=[-f[2]*f[0],-f[2]*f[1],1-f[2]*f[2]],right=[f[1]*up[2]-f[2]*up[1],f[2]*up[0]-f[0]*up[2],f[0]*up[1]-f[1]*up[0]];return Math.atan2(dot(l,right),dot(l,up));}
function venusState(at,o,astro){const s=g.AstroNotesBodies.state('venus',at,o,{refraction:false}),light=g.AstroNotesBodies.light('venus',at),state={azimuth:s.azimuth,geometricAltitude:s.altitude,illuminatedFraction:light.fraction,magnitude:light.magnitude,distanceAU:s.distanceAU,
diameterArcsec:s.angularRadius*7200,elongation:light.elongation,visibility:light.visibility};return {...state,limb:limbAngle(state,astro.sun(at,o))};}
const stateOf=(body,at,o,astro)=>body==='venus'?venusState(at,o,astro):astro[body](at,o);
// 太陽から10°以内は明るい空に紛れる目安
function venusSeason(s){if(s.elongation<10)return {ja:'太陽の近く',en:'Near the Sun',note:`太陽から ${num(s.elongation)}° しか離れておらず、見えにくい時期です`};
return s.visibility==='evening'?{ja:'宵の明星',en:'Evening Star',note:`日没後の西の空。太陽から ${num(s.elongation)}° 離れています`}:{ja:'明けの明星',en:'Morning Star',note:`日の出前の東の空。太陽から ${num(s.elongation)}° 離れています`};}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function svg(tag,attrs,parent){const e=document.createElementNS(NS,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(parent)parent.append(e);return e;}
function text(s,x,y,t,attrs={}){const e=svg('text',{x,y,...attrs},s);e.textContent=t;return e;}
function panel(title,caption,en){const e=el('section','alm-panel');if(en)e.append(el('p','alm-panel-kicker',en));e.append(el('h2','',title));if(caption)e.append(el('p','alm-caption',caption));return e;}
function daylight(day,o,ev,astro){let above=astro.sun(day,o).upperLimbAltitude>=0,start=day,total=0;for(const e of ev){if(above)total+=e.at-start;start=e.at;above=e.kind==='rise';}if(above)total+=T.addDays(day,1)-start;return total;}
function data(day,p,events,astro){
 const observer={latitude:p.latitude,longitude:p.longitude,elevation:0},bodies={},end=T.addDays(day,1),span=end-day;
 for(const body of view.body==='venus'?['sun','moon','venus']:['sun','moon']){try{const ev=events(body,day,p),points=[];for(let i=0;i<=96;i++){const at=day+i*span/96,s=stateOf(body,at,observer,astro);if(!Number.isFinite(s.geometricAltitude))throw Error('Unavailable');
 points.push({at,alt:s.geometricAltitude,az:s.azimuth});}bodies[body]={events:ev,points,noon:stateOf(body,T.atHour(day,12),observer,astro)};}catch{bodies[body]={error:true};}}
 return {day,end,observer,bodies,daylight:bodies.sun.error?null:daylight(day,observer,bodies.sun.events,astro)};
}
function phaseLabel(s){const f=s.illuminatedFraction;if(f<.005)return '新月に近い月';if(f>.995)return '満月に近い月';if(f>.45&&f<.55)return s.waxing?'上弦のころ':'下弦のころ';return s.waxing?'満ちていく月':'欠けていく月';}
const DIR16=['北','北北東','北東','東北東','東','東南東','南東','南南東','南','南南西','南西','西南西','西','西北西','北西','北北西'],dir16=az=>DIR16[Math.round(((az%360)+360)%360/22.5)%16];
function duration(ms){if(!Number.isFinite(ms))return '—';const n=Math.floor(ms/60000);return `${Math.floor(n/60)}時間${n%60}分`;}
// 2026-10-20 出入りの方向は天球図：中心が天頂、外周が地平線、北が上。地平線より上の道筋を描き、今の位置を点で示す
function compass(body,info,stateAt){
 const C=150,R=112,s=svg('svg',{viewBox:'6 6 288 288',class:'alm-compass',role:'img','aria-label':`${NAMES[body]}の空の道筋と出入りの方位図`}),color='var(--alm-active)';
 const pt=(alt,az)=>{const r=R*(90-Math.max(0,alt))/90,a=az*Math.PI/180;return[C+r*Math.sin(a),C-r*Math.cos(a)];};
 const defs=svg('defs',{},s),grad=svg('radialGradient',{id:'almDomeFill'},defs);svg('stop',{offset:'0%','stop-color':color,'stop-opacity':.1},grad);svg('stop',{offset:'100%','stop-color':color,'stop-opacity':0},grad);
 const glow=svg('filter',{id:'almDomeGlow',x:'-50%',y:'-50%',width:'200%',height:'200%'},defs);svg('feGaussianBlur',{stdDeviation:3.2},glow);
 svg('circle',{cx:C,cy:C,r:R,fill:'url(#almDomeFill)',stroke:'var(--alm-dome)','stroke-width':1.2},s);
 for(const alt of [30,60])svg('circle',{cx:C,cy:C,r:R*(90-alt)/90,fill:'none',stroke:'var(--alm-dome)','stroke-dasharray':'2 4'},s);
 for(let a=0;a<360;a+=15){const t=a*Math.PI/180,l=a%90?5:9;svg('line',{x1:C+R*Math.sin(t),y1:C-R*Math.cos(t),x2:C+(R+l)*Math.sin(t),y2:C-(R+l)*Math.cos(t),stroke:a%90?'var(--alm-dome)':'var(--secondary)'},s);}
 for(const[a,t]of [[0,'N'],[90,'E'],[180,'S'],[270,'W']]){const r=R+20,x=C+r*Math.sin(a*Math.PI/180),y=C-r*Math.cos(a*Math.PI/180)+4;text(s,x,y,t,{'text-anchor':'middle',fill:'var(--secondary)','font-size':14,'letter-spacing':'.1em'});}
 text(s,C+3,C-R*(60/90)+13,'30°',{fill:'var(--secondary)','font-size':11});text(s,C+3,C-R*(30/90)+13,'60°',{fill:'var(--secondary)','font-size':11});
 // 選んだ時刻を含む1回の出から入りまでを1本で描く。沈んでいる時刻なら次に出る回。
 // 2026-11-25 ユーザー「日を跨ぐと切れる」：0〜24時の点を区間ごとに描いていたので、夜半に昇っている月は0時と24時で途切れていた
 const track=svg('g',{},s),line=(r)=>{if(r.length<2)return;const d=r.map((q,i)=>(i?'L':'M')+q[0].toFixed(1)+','+q[1].toFixed(1)).join(' ');svg('path',{d,fill:'none',stroke:color,'stroke-width':5,opacity:.35,filter:'url(#almDomeGlow)'},track);
  svg('path',{d,fill:'none',stroke:color,'stroke-width':2,'stroke-linecap':'round'},track);},
  ring=(az)=>{const[x,y]=pt(0,az);svg('circle',{cx:x,cy:y,r:5,fill:'var(--bg)',stroke:color,'stroke-width':2},track);};
 const STEP=600000,LIMIT=180,up=(t)=>{const st=stateAt(t);return Number.isFinite(st.geometricAltitude)&&st.geometricAltitude>=0;};
 const edge=(inside,outside)=>{for(let i=0;i<14;i++){const m=(inside+outside)/2;if(up(m))inside=m;else outside=m;}return inside;};
 const passAround=(t)=>{
  let a=t,k=0;while(k<LIMIT&&!up(a)){a+=STEP;k++;}if(k>=LIMIT)return null;
  let start=a,n=0;while(n<LIMIT&&up(start-STEP)){start-=STEP;n++;}if(n>=LIMIT)return null;
  let end=a;n=0;while(n<LIMIT&&up(end+STEP)){end+=STEP;n++;}if(n>=LIMIT)return null;
  start=edge(start,start-STEP);end=edge(end,end+STEP);
  const N=Math.max(24,Math.ceil((end-start)/300000)),r=[];for(let i=0;i<=N;i++){const st=stateAt(start+(end-start)*i/N);r.push(pt(st.geometricAltitude,st.azimuth));}
  return {start,end,from:t,r,rise:stateAt(start).azimuth,set:stateAt(end).azimuth};};
 // 出入りの時刻と方位は上の「出・入り」の欄にあるので、ここは点だけ（2026-10-20 同じ時刻・方位が3か所に出ていた）
 const fallback=()=>{const runs=[];let run=null;for(const p of info.points||[]){if(p.alt>=0){if(!run)runs.push(run=[]);run.push(pt(p.alt,p.az));}else run=null;}
  for(const r of runs)line(r);for(const e of info.events)ring(e.azimuth);
  if(!info.events.length&&!runs.length)text(track,C,C+4,'この日は地平線の上に出ません',{'text-anchor':'middle',fill:'var(--secondary)','font-size':12});};
 let pass;const draw=(t)=>{track.replaceChildren();pass=stateAt&&Number.isFinite(t)?passAround(t):null;if(!pass){pass={start:-Infinity,end:Infinity,from:-Infinity};fallback();return;}line(pass.r);ring(pass.rise);ring(pass.set);};
 const keep=(t)=>pass&&(t>=pass.start&&t<=pass.end||t<pass.start&&t>=pass.from);
 if(!stateAt)draw(NaN);
 const halo=svg('circle',{r:11,fill:color,opacity:.25,filter:'url(#almDomeGlow)'},s),dot=svg('circle',{r:5,fill:color,stroke:'var(--bg)','stroke-width':1.5},s);
 // 方位は点の横に書く（2026-10-20 ユーザー「説明もなんか浮いてる」：時刻・高度・方位の文字のかたまりを図から離して置いていた）。円の内側へ寄せて枠からはみ出さない
 const azText=text(s,C,C,'',{'text-anchor':'middle',fill:'var(--text)','font-size':17,'font-weight':600,'paint-order':'stroke',stroke:'var(--bg)','stroke-width':4,'stroke-linejoin':'round'});
 s.place=(alt,az,t)=>{if(stateAt&&!keep(t))draw(t);const up=Number.isFinite(alt)&&alt>=0,[x,y]=pt(up?alt:0,az);for(const e of [halo,dot]){e.setAttribute('cx',x);e.setAttribute('cy',y);e.setAttribute('opacity',up?e===halo?.25:1:0);}
  const dx=C-x,dy=C-y,len=Math.hypot(dx,dy)||1,lx=x+dx/len*34,ly=y+dy/len*34+6;azText.setAttribute('x',lx.toFixed(1));azText.setAttribute('y',ly.toFixed(1));
  azText.textContent=up?`${dir16(az)} ${Math.round(az)}°`:'';};
 return s;
}
function render(root,day,p,events,astro,options={}){
 stop();root.replaceChildren();const end=T.addDays(day,1),minutes=Math.round((end-day)/60000);
 if(view.day!==null&&view.day!==date(day)){view.live=false;if(view.wallMinute!==null)view.minute=(T.atHour(day,Math.floor(view.wallMinute/60))+view.wallMinute%60*60000-day)/60000;}
 if(date(day)!==date(Date.now()))view.live=false;
 if(view.minute===null||view.live)view.minute=date(Date.now())===date(day)?(Date.now()-day)/60000:(T.atHour(day,12)-day)/60000;
 view.day=date(day);view.minute=Math.max(0,Math.min(minutes-1/60000,view.minute));
 if(getAuto()&&!view.manual&&view.pick)view.body=preferredBody(day+view.minute*60000,p,astro)||view.body;
 view.pick=false;
 const body=view.body,name=NAMES[body];root.dataset.body=body;
 const tabs=el('div','alm-switch');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','表示する天体');
 for(const[b,label,mark]of bodyTabs()){const button=el('button','',label);button.type='button';button.dataset.body=b;button.setAttribute('aria-pressed',String(b===body));const icon=el('span','',mark);icon.setAttribute('aria-hidden','true');button.prepend(icon);button.onclick=()=>{view.manual=true;
 if(view.body===b)return;view.body=b;render(root,day,p,events,astro,options);root.querySelector(`[data-body="${b}"]`)?.focus({preventScroll:true});};tabs.append(button);}
 tabs.onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const order=bodyTabs().map(t=>t[0]),at=order.indexOf(view.body),next=order[(at+(e.key==='ArrowLeft'?order.length-1:1))%order.length];tabs.querySelector(`[data-body="${next}"]`).click();};root.append(tabs);
 // 金星の計算は別読み込み。太陽と月だけ見る人に読ませない
 if(body==='venus'&&!g.AstroNotesBodies?.ready?.()){const box=panel('金星を計算しています','少しお待ちください。');root.append(box);const again=()=>{if(view.body==='venus'&&root.contains(box))render(root,day,p,events,astro,options);};
 Promise.resolve(g.AstroNotesBodies?.ensure?.('venus')).then(()=>{if(!g.AstroNotesBodies?.ready?.())throw Error('Unavailable');again();}).catch(()=>{if(!root.contains(box))return;box.replaceChildren(el('h2','','金星の情報を取得できませんでした'),el('p','alm-caption','通信を確認して再計算してください。'));
 const retry=el('button','chip','再計算');retry.type='button';retry.onclick=again;box.append(retry);});return;}
 let d;try{d=data(day,p,events,astro);}catch{d=null;}
 if(!d||d.bodies[body].error){const box=panel(`${name}の情報を取得できませんでした`,'撮影地点・日付を確認して再計算してください。'),retry=el('button','chip','再計算');retry.type='button';retry.onclick=()=>render(root,day,p,events,astro,options);box.append(retry);root.append(box);return;}
 const at=()=>day+view.minute*60000,info=d.bodies[body];
 const hero=el('section','alm-hero'),visual=el('div','alm-orb-stage'),portrait=el('canvas','alm-portrait');portrait.setAttribute('role','img');
 // 2026-10-19 太陽の絵は高度・時刻に関係なく常に同じ（AstroNotesSunPortrait）。読めなければ従来の丸を使う
 const sunCanvas=g.AstroNotesSunPortrait?el('canvas','alm-portrait alm-sun-portrait'):null,sun=sunCanvas||el('div','alm-solar-orb');sun.setAttribute('role','img');sun.setAttribute('aria-label','太陽のイメージ');
 if(sunCanvas&&body==='sun'){try{Promise.resolve(g.AstroNotesSunPortrait.draw(sunCanvas)).catch(e=>g.AstroNotesErrors?.note('almanac.sunDraw',e));}catch(e){globalThis.AstroNotesErrors?.note('almanac.sunDraw',e);}}
 visual.append(body==='sun'?sun:portrait);const rim=el('div','alm-orbit-rim');rim.setAttribute('aria-hidden','true');visual.append(rim);
 const content=el('div','alm-hero-copy'),kicker=el('p','alm-eyebrow',{moon:'LUNAR NOTES',sun:'SOLAR NOTES',venus:'VENUS NOTES'}[body]),title=el('h2','alm-hero-title'),moment=el('p','alm-moment');
 const english=el('p','alm-phase-english'),names=el('div','alm-moon-names');
 const nameRow=el('div','alm-name-row');nameRow.append(title,english);content.append(kicker,nameRow,names,moment);const metrics=el('div','alm-metrics'),metricValues=[];
 for(const label of {moon:['月齢','輝面','地球からの距離'],sun:['昼の長さ'],venus:['輝面','見かけの大きさ','明るさ']}[body]){const item=el('div','alm-metric'),value=el('strong');item.append(el('span','',label),value);metrics.append(item);metricValues.push(value);}content.append(metrics);hero.append(visual,content);
 root.append(hero);
 const textureStatus=el('div','alm-texture-status');textureStatus.setAttribute('role','status');root.append(textureStatus);
 const times=el('div','alm-event-pair');
 const riseName={sun:'日の出',moon:'月の出',venus:'金星の出'}[body],setName={sun:'日の入',moon:'月の入',venus:'金星の入'}[body];
 // 出も入も選んだ日の0〜24時。月と金星は入が出より早い日があるので、どの日の時刻かを見出しに書く
 const onDay=body==='sun'?'':` ${date(day).slice(5).replace('-','/')}`;
 for(const[kind,label]of [['rise',riseName],['set',setName]]){const item=el('div','alm-event'),hits=info.events.filter(e=>e.kind===kind);item.dataset.kind=kind;
 item.append(el('span','alm-event-label',`${kind==='rise'?'↑':'↓'} ${label}${onDay}`),el('strong','alm-event-time',hits.length?hits.map(e=>eventTime(e.at)).join(' / '):'なし'),el('span','alm-event-direction',hits.length?hits.map(e=>`${dir16(e.azimuth)} ${num(e.azimuth)}°`).join(' / '):'この日はありません'));
 times.append(item);}root.append(times);
 // 2026-10-20 ユーザー「ホームからの予測・構図・地図・記録への連携、リンクを置くだけならいらない」→「消そう」：道具へのボタンは置かない（移動はメニュー）
 const chart=panel('空をたどる',`${name}の1日の高さと方向。0°が地平線、背景はその時刻の空の色です。`,'SKY PATH');
 // 2026-10-20 ユーザー「朝焼け夕焼けのグラデーションわかるように」：背景は光の時間と同じ空の色（skyColor）で、ゴールデン・ブルーアワーを濃く
 // 2026-10-20 高度グラフ：太陽の高度で昼・薄明・夜の帯を敷き、地平線より上の道筋を光らせ、出入りと最も高い時刻を書き込む
 const axisFont=narrow()?25:19,s=svg('svg',{viewBox:narrow()?'-18 18 748 302':'0 18 720 302',class:'alm-chart',role:'img','aria-label':`${name}の0時から24時までの高度グラフ`}),x=t=>48+(t-day)/(d.end-day)*650,y=a=>238-a*2;
 const defs=svg('defs',{},s),clip=svg('clipPath',{id:'almChartClip'},defs);svg('rect',{x:48,y:40,width:650,height:228},clip);
 const up=svg('clipPath',{id:'almChartUp'},defs);svg('rect',{x:48,y:40,width:650,height:y(0)-40},up);const down=svg('clipPath',{id:'almChartDown'},defs);svg('rect',{x:48,y:y(0),width:650,height:268-y(0)},down);
 const area=svg('linearGradient',{id:'almChartArea',x1:0,y1:0,x2:0,y2:1},defs);svg('stop',{offset:'0%','stop-color':'var(--alm-active)','stop-opacity':.32},area);svg('stop',{offset:'100%','stop-color':'var(--alm-active)','stop-opacity':0},area);
 const glow=svg('filter',{id:'almChartGlow',x:'-20%',y:'-50%',width:'140%',height:'200%'},defs);svg('feGaussianBlur',{stdDeviation:4},glow);
 const sunPts=d.bodies.sun.error?null:d.bodies.sun.points;
 if(sunPts){const band=svg('linearGradient',{id:'almChartSky',x1:0,y1:0,x2:1,y2:0},defs);for(const q of sunPts){const h=q.alt,o=h>=6?.1:h>=-4?.5:h>=-6?.42:h>=-12?.28:h>=-18?.12:0;svg('stop',{offset:`${((q.at-day)/(d.end-day)*100).toFixed(2)}%`,'stop-color':skyColor(h),'stop-opacity':o},band);
 }svg('rect',{x:48,y:52,width:650,height:216,fill:'url(#almChartSky)'},s);}
 for(const alt of [90,60,30,-15]){svg('line',{x1:48,y1:y(alt),x2:698,y2:y(alt),stroke:'var(--alm-grid)','stroke-dasharray':'2 5'},s);text(s,40,y(alt)+7,`${alt}°`,{'text-anchor':'end',fill:'var(--secondary)','font-size':axisFont});}
 text(s,40,y(0)+7,'0°',{'text-anchor':'end',fill:'var(--secondary)','font-size':axisFont});
 for(let hour=0;hour<=24;hour+=3){const hx=x(T.atHour(day,hour));svg('line',{x1:hx,y1:268,x2:hx,y2:hour%6?272:276,stroke:'var(--secondary)'},s);if(hour%6===0)text(s,hx,306,`${hour}時`,{'text-anchor':'middle',fill:'var(--secondary)','font-size':axisFont});}
 const line=info.points.map((p,i)=>(i?'L':'M')+x(p.at).toFixed(1)+','+y(p.alt).toFixed(1)).join(' ');
 svg('path',{d:`${line} L${x(info.points.at(-1).at)},${y(0)} L${x(info.points[0].at)},${y(0)} Z`,fill:'url(#almChartArea)','clip-path':'url(#almChartUp)'},s);
 svg('path',{d:line,fill:'none',stroke:'var(--alm-active)','stroke-width':7,opacity:.4,filter:'url(#almChartGlow)','clip-path':'url(#almChartUp)'},s);
 svg('path',{d:line,fill:'none',stroke:'var(--alm-active)','stroke-width':3,'stroke-linecap':'round','clip-path':'url(#almChartUp)'},s);
 svg('path',{d:line,fill:'none',stroke:'var(--alm-active)','stroke-width':1.5,opacity:.45,'stroke-dasharray':'3 6','clip-path':'url(#almChartDown)'},s);
 svg('line',{x1:48,y1:y(0),x2:698,y2:y(0),stroke:'var(--secondary)','stroke-width':1.2},s);
 for(const e of info.events){const ex=x(e.at),rise=e.kind==='rise';svg('path',{d:rise?`M${ex-6},${y(0)+9}L${ex},${y(0)+1}L${ex+6},${y(0)+9}Z`:`M${ex-6},${y(0)+1}L${ex},${y(0)+9}L${ex+6},${y(0)+1}Z`,fill:'var(--alm-active)'},s);}
 const peak=info.points.reduce((a,b)=>b.alt>a.alt?b:a);let peakText=null,peakBox=null;if(peak.alt>0){const px=x(peak.at),py=y(peak.alt);peakBox={x:Math.max(130,Math.min(620,px)),y:Math.max(70,py-28)};svg('line',{x1:px,y1:py-6,x2:px,y2:py-20,stroke:'var(--alm-active)'},s);
 peakText=text(s,peakBox.x,peakBox.y,`最も高い ${time(peak.at)}  ${num(peak.alt)}°`,{'text-anchor':'middle',fill:'var(--text)','font-size':20,'paint-order':'stroke',stroke:'var(--bg)','stroke-width':5,'stroke-linejoin':'round'});}
 const cursor=svg('line',{y1:52,y2:268,stroke:'var(--secondary)','stroke-dasharray':'3 5'},s),
  // 時刻は縦線の上、高度は点の横に書く（読み取りの文字のかたまりは置かない）
  label={'paint-order':'stroke',stroke:'var(--bg)','stroke-width':5,'stroke-linejoin':'round'},
  timeText=text(s,0,44,'',{'text-anchor':'middle',fill:'var(--text)','font-size':narrow()?30:22,'font-weight':700,...label}),altText=text(s,0,0,'',{fill:'var(--alm-active)','font-size':narrow()?28:21,'font-weight':600,...label}),halo=svg('circle',{r:13,fill:'var(--alm-active)',opacity:.3,
  filter:'url(#almChartGlow)','clip-path':'url(#almChartClip)'},s),dot=svg('circle',{r:6,fill:'var(--alm-active)',stroke:'var(--bg)','stroke-width':2,'clip-path':'url(#almChartClip)'},s);if(peakText&&s.insertBefore)s.insertBefore(peakText,halo);
  const dome=compass(body,info,(t)=>stateOf(body,t,d.observer,astro));
 let drawGeneration=AstroNotesLibrary.gate(),lastDetailAt=-Infinity;
 const update=(smooth=false)=>{
  const state=stateOf(body,at(),d.observer,astro),t=time(at());view.wallMinute=new Date(at()).getHours()*60+new Date(at()).getMinutes()+new Date(at()).getSeconds()/60+new Date(at()).getMilliseconds()/60000;cursor.setAttribute('x1',x(at()));cursor.setAttribute('x2',x(at()));
  for(const e of [dot,halo]){e.setAttribute('cx',x(at()));e.setAttribute('cy',y(state.geometricAltitude));}dome.place(state.geometricAltitude,state.azimuth,at());
  if(smooth&&Math.abs(at()-lastDetailAt)<1000)return;lastDetailAt=at();
  let lunar=null;if(body==='moon'){try{lunar=g.AstroNotesLunarNames?.describe(at(),state,astro);}catch(e){globalThis.AstroNotesErrors?.note('almanac.lunarName',e);}if(!lunar)lunar={ja:phaseLabel(state),en:''};}
  let solar=null;if(body==='sun'){try{solar=g.AstroNotesSolarTerms?.describe(at())||null;}catch(e){globalThis.AstroNotesErrors?.note('almanac.solarTerm',e);}}
  const venus=body==='venus'?venusSeason(state):null;
  title.textContent=lunar?lunar.ja:solar?solar.sekki.ja:venus?venus.ja:'この日の太陽';english.textContent=lunar?.en||solar?.sekki.en||venus?.en||'';names.replaceChildren();kicker.hidden=false;if(venus)names.append(el('p','alm-solar-kou-sub',venus.note));
  if(solar){const kou=el('p','alm-solar-kou',`${solar.kou.pos}　${solar.kou.kana}`),sub=el('p','alm-solar-kou-sub',solar.next?`次の節気 ${solar.next.ja} ${date(solar.next.at).slice(5).replace('-','/')}`:'');names.append(kou,sub);}
  if(lunar?.event){const e=lunar.event;
   if(e.kind===2){english.textContent=e.name[1];
    if(e.tags.length){const tags=el('div','alm-moon-tags');for(const [,en]of e.tags)tags.append(el('span','',en));names.append(tags);}
   }
  }
  // 時刻と高度・方位は「空をたどる」の図の中だけに出す（2026-10-20 同じ値が上の欄と下の2か所に出ていた）。上は月の満ち欠けの出来事だけ
  moment.textContent='';
  if(lunar?.event){const e=lunar.event,zone=T.zone()==='Asia/Tokyo'?'':' '+T.zoneLabel(e.at);moment.textContent=`${['新月','上弦','満月','下弦'][e.kind]} ${eventTime(e.at)}${zone}`;}
  moment.hidden=!moment.textContent;
  const values=body==='moon'?[num(lunar?.age??state.synodicAge),`${(state.illuminatedFraction*100).toFixed(1)}%`,`${Math.round(state.distanceKm/1000).toLocaleString('ja-JP')}万km`]:body==='venus'?[`${(state.illuminatedFraction*100).toFixed(1)}%`,`${state.diameterArcsec.toFixed(0)}″`,
  `${state.magnitude.toFixed(1).replace('-','−')}等`]:[duration(d.daylight)];
  if(body==='moon')values[2]=`${(state.distanceKm/10000).toFixed(1)}万km`;
  metricValues.forEach((e,i)=>e.textContent=values[i]);
  {const cx=x(at()),cy=y(state.geometricAltitude),right=cx<560;timeText.setAttribute('x',Math.max(80,Math.min(670,cx)).toFixed(1));timeText.textContent=t;
   altText.setAttribute('x',(cx+(right?16:-16)).toFixed(1));// 最も高いの文字と重なるところでは点の下に書く
   const ay=cy-12,hitPeak=peakBox&&Math.abs(cx-peakBox.x)<(narrow()?190:170)&&ay>peakBox.y-30&&ay-28<peakBox.y+6;altText.setAttribute('y',Math.max(74,Math.min(262,hitPeak?cy+36:ay)).toFixed(1));altText.setAttribute('text-anchor',right?'start':'end');
   altText.textContent=`${num(state.geometricAltitude)}°`;
   s.setAttribute('aria-label',`${name}の0時から24時までの高度グラフ。${t} 高度 ${num(state.geometricAltitude)}°・方位 ${dir16(state.azimuth)} ${num(state.azimuth)}°`);}
  if(body==='venus'){if(!g.AstroNotesVenusPortrait)textureStatus.textContent='金星の描画を読み込めませんでした。ページを再読み込みしてください。';else g.AstroNotesVenusPortrait.draw(portrait,state).then(result=>{if(result.stale||!root.contains(portrait))return;if(result.texture){textureStatus.replaceChildren();return;
  }textureStatus.textContent='金星の画像を読み込めないため、満ち欠けの形だけを表示しています。';const retry=el('button','chip','画像を再試行');retry.type='button';retry.onclick=()=>{g.AstroNotesVenusPortrait.retry();update();};textureStatus.append(retry);}).catch(()=>{textureStatus.textContent='金星の描画を更新できませんでした。時刻を動かして再試行してください。';});
  portrait.setAttribute('aria-label',`金星の形。輝面 ${(state.illuminatedFraction*100).toFixed(1)}%`);}
  if(body==='moon'){
   const generation=drawGeneration.next();
   if(!g.AstroNotesMoonPortrait){textureStatus.textContent='月の描画を読み込めませんでした。ページを再読み込みしてください。';return;}
   g.AstroNotesMoonPortrait.draw(portrait,state).then(result=>{if(!drawGeneration.current(generation)||!root.contains(portrait))return;if(result.texture){textureStatus.replaceChildren();return;}textureStatus.textContent='月面画像を読み込めないため、満ち欠けの形だけを表示しています。';const retry=el('button','chip','画像を再試行');
   retry.type='button';retry.onclick=()=>{g.AstroNotesMoonPortrait.retry?.();update();};textureStatus.append(retry);}).catch(()=>{if(drawGeneration.current(generation))textureStatus.textContent='月の描画を更新できませんでした。時刻を動かして再試行してください。';});
  }
 };
 const domeBox=el('div','alm-dome-box');domeBox.append(dome);
 const viz=el('div','alm-sky'),light=body==='sun'?twilightLines(day,d,astro):null;
 // 2026-10-20 ユーザー「ここが分断しててやだ」→「説明もなんか浮いてる」→「無理にまとめなくてよくない?」→
 // 「せっかく下に日付があるんだから時間に切り替えられるようにしたらいいじゃん」：時刻は下の日付のバーを「時刻」に切り替えて動かす（地図・構図と同じ操作）。
 // パネルの中のつまみと読み取りの文字は置かず、時刻と高度はグラフの中、方位は天球図の中に書く。
 //   スマホ：グラフ（横いっぱい）→ 天球図（真ん中）→ 光の時間の2行
 //   広い画面：グラフと天球図を横に並べ → 光の時間の2行
 viz.append(s,domeBox);chart.append(viz);if(light)chart.append(light);
 root.append(chart);
 const week=panel('これから7日間',`${name}の時刻を比較（${T.zone()==='Asia/Tokyo'?'日本時間':T.zone()}）。`,'NEXT 7 DAYS'),table=el('table','alm-table'),thead=el('thead'),tr=el('tr');
 for(const label of ['日付',riseName,setName,body==='sun'?'昼の長さ':'正午の輝面']){const th=el('th','',label);th.scope='col';tr.append(th);}thead.append(tr);table.append(thead);const tbody=el('tbody');
 for(let n=0;n<7;n++){const dayAt=T.addDays(day,n);if(date(dayAt)>'2030-12-31')break;const row=el('tr'),th=el('th','',date(dayAt).slice(5).replace('-','/'));th.scope='row';row.append(th);let ev=null;try{ev=events(body,dayAt,p);
 }catch{/* no events and unavailable remain distinct */}for(const kind of ['rise','set']){const hits=ev?.filter(e=>e.kind===kind);row.append(el('td','',ev===null?'取得不能':hits.length?hits.map(e=>eventTime(e.at)).join(' / '):'なし'));}let extra='取得不能';
 try{extra=body!=='sun'?`${(stateOf(body,T.atHour(dayAt,12),d.observer,astro).illuminatedFraction*100).toFixed(1)}%`:ev?duration(daylight(dayAt,d.observer,ev,astro)):'取得不能';}catch(e){globalThis.AstroNotesErrors?.note('almanac.dayRow',e);}row.append(el('td','',extra));tbody.append(row);
 }table.append(tbody);week.append(table);if(body!=='sun')week.append(el('p','alm-caption alm-week-note',`表の輝面は各日の正午。上の${name}は下のバーで選んだ日時の${name}です。`));root.append(week);
 const detail=el('details','alm-about');detail.append(el('summary','','表示について'));
 detail.append(el('p','alm-caption',body==='venus'?'金星の絵は探査機マリナー10号の画像に、選択した撮影地点・日時の満ち欠けの陰を付け、見かけの大きさ（約10〜66秒角）に合わせて縮めています。形を見るには双眼鏡や望遠鏡が必要です。太陽から10°以内は見えにくい時期の目安で、実際の見え方は空の状態や地平線の様子で変わります。':body==='moon'?('月面の模様は提供写真から再構成した絵を、選択した日時の月の自転軸の向きと秤動（首振り）に合わせて球に貼り直して描いています。'+
 '絵の向きは NASA 科学可視化スタジオの月の画像と照合して合わせています。三日月・十六夜などの日本の夜の呼び名は、日本時で新月を含む日を1日目として数えます。十三夜は月ごとの13日目の呼称で、旧暦9月のお月見行事の判定ではありません。満ち欠けの面積と光の向きは選択した地点・日時から計算。月食の影は再現していません。細かいクレーターは再構成のため写真どおりとは限りません。新月・上弦・満月・下弦の名前は、その瞬間を含む端末のタイムゾーンの日に表示。月の絵と輝面は選択時刻の値です。満月の愛称は北米・欧米の通称。ハーベストムーンは北半球の秋分に最も近い満月、ハンターズムーンはその次。'+
 'ブルームーンは同月2回目（端末のタイムゾーン）、季節のブルームーンは二分二至で区切る季節に4回ある満月の3回目。スーパームーン／マイクロムーンは統一された定義がないため、当年の地心距離範囲の近い側／遠い側10％に入る満月を目安にしています。'):'太陽の絵はイメージで、高度や時刻では変わりません。時刻・高度・方位は選択した撮影地点と日付から計算しています。二十四節気・七十二候は太陽の視黄経から求め、候の名前とよみは国立天文台 暦Wiki「七十二候」の宝暦暦以降の表に、節気の日時は国立天文台の暦要項に合わせています（2020〜2030年）。英語名は一般的な英訳です。'));
 root.append(detail);update();
 const refresh=()=>{
  if(!view.live||root.isConnected===false||document.hidden||options.isActive&&!options.isActive())return;
  const now=Date.now();if(date(now)!==date(day)){view.day=null;view.minute=null;view.wallMinute=null;options.onLiveDay?.();return;}
  view.minute=Math.max(0,Math.min(minutes-1/60000,(now-day)/60000));
  update();options.onLive?.(at());
 };
 active={render:()=>render(root,day,p,events,astro,options),refresh,at:()=>at(),
  // 下のバー（時刻）から動かす。描き直さず、点と文字だけ動かす
  setAt:(t,smooth=false)=>{if(!Number.isFinite(t))return;view.live=false;view.minute=Math.max(0,Math.min(minutes-1/60000,(t-day)/60000));update(smooth);}};
 if(typeof document.addEventListener==='function')timer=setInterval(refresh,15000);
}
// 太陽の高さで空の色をなめらかに変える（夜→天文・航海薄明→ブルーアワー→ゴールデンアワー→昼）。光の時間の帯と空をたどるで共通
const SKY_KEYS=[[-18,[11,16,36]],[-12,[28,43,92]],[-6,[53,82,168]],[-4,[150,110,150]],[0,[232,140,70]],[6,[240,194,122]],[12,[134,184,228]]];
function skyColor(h){const K=SKY_KEYS;if(h<=K[0][0])return `rgb(${K[0][1]})`;for(let i=1;i<K.length;i++)if(h<=K[i][0]){const[a0,c0]=K[i-1],[a1,c1]=K[i],f=(h-a0)/(a1-a0);return `rgb(${c0.map((v,k)=>Math.round(v+(c1[k]-v)*f)).join(',')})`;}return `rgb(${K.at(-1)[1]})`;}
const NARROW='(max-width:600px)',narrow=()=>typeof g.matchMedia==='function'&&g.matchMedia(NARROW).matches;
// 幅をまたいだら並べ方を作り直す
if(typeof g.matchMedia==='function'){try{g.matchMedia(NARROW).addEventListener('change',()=>active?.render());}catch{/* 古い端末は幅の変化を受け取れないだけ */}}
// 光の時間（2026-10-20）。最初はホームの太陽に帯の欄を置いたが、「空をたどる」の背景が同じ空の色の帯になったので、
// 帯は背景へ一本化し、ここではゴールデンアワー（太陽高度 +6°〜−4°）とブルーアワー（−4°〜−6°）の時刻の2行だけを作る
function twilightLines(day,d,astro){
 const pts=d.bodies.sun.error?null:d.bodies.sun.points;if(!pts||pts.length<2)return null;
 const obs=d.observer,alt=at=>astro.sun(at,obs).geometricAltitude;
 // 隣の点のあいだで高さ h を横切る時刻を、二分法で1分より細かく求める
 const cross=(h,rising)=>{for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];if((a.alt-h)*(b.alt-h)>0||a.alt===b.alt)continue;if((b.alt>a.alt)!==rising)continue;let lo=a.at,hi=b.at;for(let k=0;k<20;k++){const m=(lo+hi)/2;((alt(m)-h)*(a.alt-h)>0)?lo=m:hi=m;}return (lo+hi)/2;}return null;};
 const range=(a,b)=>a!==null&&b!==null?`${eventTime(a)}–${eventTime(b)}`:'—';
 const legend=el('div','alm-tw-legend');
 for(const[label,v]of [['ゴールデンアワー',`${range(cross(-4,true),cross(6,true))} / ${range(cross(6,false),cross(-4,false))}`],['ブルーアワー',`${range(cross(-6,true),cross(-4,true))} / ${range(cross(-4,false),cross(-6,false))}`]]){const row=el('p','alm-tw-row');row.append(el('b','',label),el('span','',v));
 legend.append(row);}
 return legend;
}
// Trial event model. The controller owns fetching, generations, DOM and weather.
// Absolute instants cross this boundary; HomeTime owns civil days (including DST).
const SKY_DAY=86400000,SKY_HOUR=3600000,SKY_MIN=60000,SKY_PLANETS=['mercury','venus','mars','jupiter','saturn'];
const SKY_NAMES={moon:'月',mercury:'水星',venus:'金星',mars:'火星',jupiter:'木星',saturn:'土星'};
const SKY_CONDITIONS=['天気は未取得','山・建物・街明かりによる遮りは含みません'];
// These are year-specific published predictions, never annual recurrences.
// Coverage is deliberately reported, rather than implying other showers do not occur.
const SKY_METEORS=[
 {id:'geminids-2026',title:'ふたご座流星群が極大',at:Date.parse('2026-12-14T23:00:00+09:00'),watch:Date.parse('2026-12-15T01:00:00+09:00'),
  source:'https://www.nao.ac.jp/astro/sky/2026/12-topics02.html',reference:'東京付近では12/15の00:00〜02:00頃が観察の目安（日本時間）。'},
 {id:'quadrantids-2027',title:'しぶんぎ座流星群が極大',at:Date.parse('2027-01-04T12:00:00+09:00'),watch:Date.parse('2027-01-04T05:00:00+09:00'),
  source:'https://www.nao.ac.jp/astro/sky/2027/01-topics03.html',reference:'東京付近では01/04の05:00頃が観察の目安（日本時間）。極大予想は日本の昼間です。'}
];
function skyAbort(){const e=new Error('天体ショーの計算を取り消しました');e.name='AbortError';return e;}
function skyCheckpoint(options){
 const clock=()=>g.performance?.now?.()??Date.now();let tick=clock();
 return async(force=false)=>{if(options.isCurrent?.()===false)throw skyAbort();if(force||clock()-tick>=8){await(options.yieldTask?options.yieldTask():new Promise(resolve=>setTimeout(resolve,0)));tick=clock();if(options.isCurrent?.()===false)throw skyAbort();}};
}
function skyObserver(point){
 if(!point||!Number.isFinite(point.latitude)||Math.abs(point.latitude)>90||!Number.isFinite(point.longitude)||Math.abs(point.longitude)>180)throw Error('観測地点を確認してください');
 return {latitude:point.latitude,longitude:point.longitude,elevation:Number.isFinite(point.elevation)?point.elevation:0};
}
function skyAltitude(state){const a=state.geometricAltitude??state.altitude;if(!Number.isFinite(a))throw Error('高度を計算できません');return a;}
function skyState(B,body,at,observer){const s=B.state(body,at,observer,{refraction:false});if(!Number.isFinite(s.azimuth))throw Error('方位を計算できません');return {...s,altitude:skyAltitude(s)};}
function skySeparation(a,b){const r=Math.PI/180,x=a.altitude*r,y=b.altitude*r;return Math.acos(Math.max(-1,Math.min(1,Math.sin(x)*Math.sin(y)+Math.cos(x)*Math.cos(y)*Math.cos((a.azimuth-b.azimuth)*r))))/r;}
function skyIssue(kind,message,retryable=false,severity='warning'){return {kind,message,retryable,severity};}
function skyPreview(body,at){return {kind:'skymap',body,at};}
function skyLocalSummary(astro,at,observer){
 const sun=skyAltitude(astro.sun(at,observer)),moon=astro.moon(at,observer),up=skyAltitude(moon)>=0;
 return `参考時刻の選択地点：太陽高度 ${num(sun)}°、月は${up?'地平線の上':'地平線の下'}${Number.isFinite(moon.illuminatedFraction)?`（輝面 ${Math.round(moon.illuminatedFraction*100)}%）`:''}。放射点の高さや最適な時間は未計算です。`;
}
// Every tested interval has explicit observing predicates. Unknown values throw;
// they never become a successful zero-event forecast.
async function skyWindows(from,to,predicate,checkpoint,step=10*SKY_MIN){
 const out=[];let previous=from,inside=predicate(from),start=inside?from:null;
 const edge=(a,b,left)=>{for(let n=0;n<18&&b-a>1000;n++){const m=(a+b)/2;if(predicate(m)===left)a=m;else b=m;}return(a+b)/2;};
 for(let at=Math.min(to,from+step);previous<to;at=Math.min(to,at+step)){
  const next=predicate(at);if(next!==inside){const cross=edge(previous,at,inside);if(next)start=cross;else {out.push({start,end:cross});start=null;}}
  previous=at;inside=next;await checkpoint();
 }if(inside)out.push({start,end:to});return out;
}
async function skyTonightModel(dayMs,observer,A,B,checkpoint,issues){
 const day=T.start(dayMs),fromMs=T.atHour(day,12),toMs=T.atHour(T.addDays(day,1),12),items=[];
 for(const body of ['moon',...SKY_PLANETS]){
  try{
   const state=at=>skyState(B,body,at,observer),good=at=>state(at).altitude>=10&&skyAltitude(A.sun(at,observer))<=-6;
   const windows=await skyWindows(fromMs,toMs,good,checkpoint);
   if(!windows.length)continue;
   let best=null,bestWindow=null;for(const w of windows)for(let at=w.start+1000;at<w.end;at+=10*SKY_MIN){const s=state(at);if(!best||s.altitude>best.altitude){best={at,...s};bestWindow=w;}await checkpoint();}
   if(!best)continue;
   const detail=body==='moon'?phaseLabel(A.moon(best.at,observer)):null;
   items.push({id:`tonight-${body}-${T.date(day)}`,kind:body==='moon'?'moon':'planet',title:SKY_NAMES[body],body,
    at:bestWindow.start,endAt:bestWindow.end,atLabel:'観察できる時間の目安',windows,peakAt:best.at,
    summary:`${detail?detail+'・':''}${dir16(best.azimuth)}の空、最も高い頃 ${Math.round(best.altitude)}°`,
    details:['太陽が地平線下6°以下、天体の高度が10°以上になる時間です。','雲や大気、街明かりによる見えやすさは判定していません。',...(windows.length>1?['表示期間に複数の観察時間があるため、最も高くなる時間帯を表示しています。']:[])],
    conditions:[...SKY_CONDITIONS],preview:skyPreview(body,best.at)});
  }catch(e){if(e.name==='AbortError')throw e;issues.push(skyIssue('tonight',`${SKY_NAMES[body]}の今夜の位置を計算できませんでした`,true));}
 }
 return {items:items.sort((a,b)=>a.at-b.at),fromMs,toMs};
}
async function skyMoonEvents(from,to,A,N,checkpoint){
 const events=[];
 // Reuse the exact elongation used by LunarNames.calendar, but only scan the
 // requested interval so a new year cannot block the UI with an annual scan.
 const norm=a=>(a%360+360)%360,begin=Math.floor(from/(6*SKY_HOUR))*6*SKY_HOUR-6*SKY_HOUR;
 let previous=begin,angle=N.elong(begin,A);if(!Number.isFinite(angle))throw Error('月相を計算できません');
 for(let at=begin+6*SKY_HOUR;at<=to+6*SKY_HOUR;at+=6*SKY_HOUR){
  const next=N.elong(at,A),advance=norm(next-angle);if(!Number.isFinite(next))throw Error('月相を計算できません');
  for(let target=(Math.floor(angle/90)+1)*90;target<=angle+advance;target+=90){
   let a=previous,b=at;for(let n=0;n<27;n++){const m=(a+b)/2;if(angle+norm(N.elong(m,A)-angle)<target)a=m;else b=m;}
   const moment=(a+b)/2,kind=Math.round(target/90)%4;if(moment<from||moment>=to)continue;
   const title=['新月','上弦の月','満月','下弦の月'][kind];
   events.push({id:`phase-${kind}-${Math.round(moment/SKY_MIN)}`,kind:'moon',title,body:'moon',at:moment,atLabel:'満ち欠けの瞬間',
    summary:kind===0?'太陽とほぼ同じ方向にあり、月を見る目安にはなりません。':'満ち欠けがこの形になる瞬間。観察しやすい時刻とは異なります。',
    details:['既存の月・太陽の地心黄経から計算しています。','月が地平線の下にある場合もあります。選択地点の空と時刻を確認してください。'],
    conditions:[...SKY_CONDITIONS],...(kind===0?{}:{preview:skyPreview('moon',moment)})});
  }previous=at;angle=next;await checkpoint();
 }return events;
}
async function skyApproaches(from,to,observer,A,B,checkpoint){
 const events=[],step=3*SKY_HOUR,begin=Math.floor((from-2*SKY_DAY)/step)*step,end=to+2*SKY_DAY;
 for(const body of SKY_PLANETS){
  const pair=at=>{const moon=skyState(B,'moon',at,observer),planet=skyState(B,body,at,observer);return {moon,planet,separation:skySeparation(moon,planet)};};
  const candidates=[];let x=begin,y=x+step,sx=pair(x).separation,sy=pair(y).separation;
  for(let z=y+step;z<=end;z+=step){
   const sz=pair(z).separation;
   if(sy<=sx&&sy<sz&&sy<12){
    let lo=x,hi=z;for(let n=0;n<22;n++){const a=lo+(hi-lo)/3,b=hi-(hi-lo)/3;if(pair(a).separation<pair(b).separation)hi=b;else lo=a;}
    const closest=(lo+hi)/2,windowFrom=closest-18*SKY_HOUR,windowTo=closest+18*SKY_HOUR;
    const good=at=>{const q=pair(at);return q.moon.altitude>=10&&q.planet.altitude>=10&&q.separation<=8&&skyAltitude(A.sun(at,observer))<=-6;};
    const windows=await skyWindows(windowFrom,windowTo,good,checkpoint);
    let best=null,bestWindow=null;for(const w of windows)for(let at=w.start+1000;at<w.end;at+=10*SKY_MIN){const q=pair(at);if(!best||q.separation<best.separation){best={at,...q};bestWindow=w;}await checkpoint();}
    if(best)candidates.push({closest,best,window:bestWindow});
   }x=y;y=z;sx=sy;sy=sz;await checkpoint();
  }
  // Topocentric lunar parallax can create two minima for one encounter.
  const chosen=[];for(const c of candidates){const old=chosen.at(-1);if(old&&c.closest-old.closest<2*SKY_DAY){if(c.best.separation<old.best.separation)chosen[chosen.length-1]=c;}else chosen.push(c);}
  for(const c of chosen){const {best:q,window:w}=c;if(w.end<=from||w.start>=to)continue;
   events.push({id:`approach-${body}-${Math.round(c.closest/(12*SKY_HOUR))}`,kind:'planet',title:`月と${SKY_NAMES[body]}が近づく`,body,at:w.start,endAt:w.end,peakAt:q.at,atLabel:'観察の目安',
    summary:`見かけの間隔 約${q.separation.toFixed(1)}°・${dir16(q.planet.azimuth)}の空`,
    details:['選択地点で月と惑星がともに高度10°以上、太陽が地平線下6°以下、間隔8°以内になる時間の目安です。',
     '表示時刻は観察の目安です。天文学上の黄経が一致する「合」や、地心から見た最接近時刻ではありません。'],
    conditions:[...SKY_CONDITIONS],preview:skyPreview(body,q.at)});
  }
 }return events;
}
async function skyIssEvents(options,observer,checkpoint,issues){
 if(typeof options.issProvider!=='function'){issues.push(skyIssue('iss','ISSの軌道情報は未取得です',true));return [];}
 const result=await options.issProvider({point:observer,fromMs:options.fromMs,toMs:options.toMs,isCurrent:options.isCurrent});await checkpoint();
 if(!result||!Array.isArray(result.passes))throw Error('ISSの軌道情報がありません');
 const providerIssues=(result.issues||[]).filter(i=>typeof i==='string'?i.trim():i?.message).map(i=>typeof i==='string'?skyIssue('iss',i):i);
 // The provider can decline a historical/distant interval without fetching a
 // TLE. Its explicit coverage reason is not a network failure or a zero-pass claim.
 if(!Number.isFinite(result.tleEpochMs)){
  if(result.passes.length===0&&Number.isFinite(result.validUntilMs)&&providerIssues.length){issues.push(...providerIssues);return [];}
  throw Error('ISSの軌道情報がありません');
 }
 issues.push(...providerIssues);const events=[];
 const validUntil=Math.min(result.tleEpochMs+7*SKY_DAY,Number.isFinite(result.validUntilMs)?result.validUntilMs:Infinity);
 for(const pass of result.passes){
  const v=pass.visible;if(!v)continue;
  if(![v.start?.at,v.end?.at,v.max?.at,v.max?.elevation,v.start?.azimuth,v.end?.azimuth].every(Number.isFinite)){issues.push(skyIssue('iss','ISSの通過データが不完全です',true));continue;}
  if(v.end.at<=options.fromMs||v.start.at>=options.toMs)continue;
  if(v.end.at>validUntil||v.start.at<result.tleEpochMs-7*SKY_DAY){issues.push(skyIssue('iss','軌道情報の有効期間外のISS予報を表示していません',true));continue;}
  const age=Math.abs(v.max.at-result.tleEpochMs)/SKY_DAY;
  events.push({id:`iss-${Math.round(pass.max?.at/SKY_MIN||v.max.at/SKY_MIN)}`,kind:'iss',title:'ISSが空を通過',body:'iss',at:v.start.at,endAt:v.end.at,peakAt:v.max.at,atLabel:'観察の目安',
   summary:`${dir16(v.start.azimuth)}から${dir16(v.end.azimuth)}へ・最大高度 約${Math.round(v.max.elevation)}°`,
   details:['ISSに日が当たり、太陽が地平線下6°以下、ISSの高度が10°以上になる時間です。',
    v.entersShadow?'終わり頃に地球の影へ入り、見えなくなります。':'見える時間は空の明るさや遮る物でも変わります。',
    `軌道情報の基準日時：${new Date(result.tleEpochMs).toISOString()}。直前に再計算してください。`,...(age>3?['軌道情報の基準から3日を超えるため、時刻・経路は特に目安です。']:[])],
   source:'https://celestrak.org/NORAD/elements/',tleEpochMs:result.tleEpochMs,validUntilMs:validUntil,conditions:[...SKY_CONDITIONS],
   preview:{kind:'iss',body:'iss',at:v.max.at}});
 }return events;
}
async function skyEvents(options={}){
 const {point,fromMs,toMs,dayMs=fromMs}=options,checkpoint=skyCheckpoint(options),issues=[],events=[];
 await checkpoint();let observer;
 try{observer=skyObserver(point);if(!Number.isFinite(fromMs)||!Number.isFinite(toMs)||toMs<=fromMs||toMs-fromMs>93*SKY_DAY||!Number.isFinite(dayMs)||new Date(fromMs).getUTCFullYear()<2020||new Date(toMs-1).getUTCFullYear()>2030)throw Error('2020〜2030年の93日以内の期間を指定してください');}
 catch(e){return {status:'error',events,tonight:{items:[],fromMs:null,toMs:null},issues:[skyIssue('input',e.message)]};}
 const A=g.AstroNotesAstro,B=g.AstroNotesBodies,N=g.AstroNotesLunarNames,wants=kind=>!options.kinds||options.kinds.includes(kind);
 let tonight={items:[],fromMs:T.atHour(T.start(dayMs),12),toMs:T.atHour(T.addDays(T.start(dayMs),1),12)},success=0;
 // Handle the promise immediately: a rejected fetch cannot become unhandled
 // while local calculations cooperatively yield.
 const issWork=wants('iss')?skyIssEvents(options,observer,checkpoint,issues).then(value=>({value}),error=>({error})):null;
 if(wants('moon'))try{if(!A||!N?.elong)throw Error('Unavailable');events.push(...await skyMoonEvents(fromMs,toMs,A,N,checkpoint));success++;}catch(e){if(e.name==='AbortError')throw e;issues.push(skyIssue('moon','月相を計算できませんでした',true));}
 try{
  if(!A||!B?.ensure)throw Error('Unavailable');await B.ensure('venus');await checkpoint(true);
  tonight=await skyTonightModel(dayMs,observer,A,B,checkpoint,issues);success++;
  if(wants('planet')){events.push(...await skyApproaches(fromMs,toMs,observer,A,B,checkpoint));success++;}
 }catch(e){if(e.name==='AbortError')throw e;issues.push(skyIssue('planet','惑星の計算を読み込めませんでした',true));}
 if(wants('meteor')){
  for(const m of SKY_METEORS){if(m.at<fromMs||m.at>=toMs)continue;let local='選択地点の空の明るさと月の位置は未計算です。';try{local=skyLocalSummary(A,m.watch,observer);}catch{/* retain explicit missing */}
   events.push({id:m.id,kind:'meteor',title:m.title,at:m.at,atLabel:'活動の極大予想',summary:'活動が最も活発になる予想時刻。選択地点の見頃とは異なります。',
    details:[m.reference,local,'国立天文台が対象年に公表した予想です。雲・街明かり・月・放射点の高さで見える数が変わります。'],source:m.source,
    referenceAt:m.watch,conditions:[...SKY_CONDITIONS,'観察時間の参考地域は東京付近。選択地点の見頃は未計算']});
  }
  issues.push(skyIssue('meteor','流星群は2026年ふたご座・2027年しぶんぎ座のみ収録しています。他の流星群は未収録です',false,'info'));success++;
 }
 if(issWork){
  await checkpoint();options.onUpdate?.({status:'partial',events:[...events].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id)),tonight,
   issues:[...issues,skyIssue('iss','ISSの軌道情報を確認しています',false,'info')],loading:true});
  const r=await issWork;if(r.error){if(r.error.name==='AbortError')throw r.error;issues.push(skyIssue('iss','ISSの軌道情報を取得できませんでした',true));}else{events.push(...r.value);success++;}
 }
 await checkpoint();events.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
 return {status:!success?'error':issues.some(i=>i.severity!=='info')?'partial':'ready',events,tonight,issues};
}
const api={data,render,phaseLabel,bodyTabs,venusState,venusSeason,getAuto,setAuto,preferredBody,stop,enter,today,skyEvents,refresh:()=>active?.refresh(),at:()=>active?.at?.()??null,setAt:(t,smooth=false)=>active?.setAt?.(t,smooth)};g.AstroNotesAlmanacDashboard=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:window);

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotesAlmanacDashboard!=='undefined')globalThis.SoramiAlmanacDashboard=AstroNotesAlmanacDashboard;if(typeof AstroNotesHomeTime!=='undefined')globalThis.SoramiHomeTime=AstroNotesHomeTime;if(typeof AstroNotesLunarNames!=='undefined')globalThis.SoramiLunarNames=AstroNotesLunarNames;
if(typeof AstroNotesMoonPortrait!=='undefined')globalThis.SoramiMoonPortrait=AstroNotesMoonPortrait;if(typeof AstroNotesSolarTerms!=='undefined')globalThis.SoramiSolarTerms=AstroNotesSolarTerms;if(typeof AstroNotesSunPortrait!=='undefined')globalThis.SoramiSunPortrait=AstroNotesSunPortrait;
