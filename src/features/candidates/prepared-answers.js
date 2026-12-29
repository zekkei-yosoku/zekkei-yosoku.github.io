/* 標準の条件の検索に、前もって作った場所カード（place-cards.js、data/candidate-places/）で答える。日付の期限は無い。
 * 2026-12-28 ユーザー「太陽の条件も30秒以内にして」: 1日分の検索はiPhone 15で224秒かかり、計算の工夫では30秒に届かないため。
 * 富士山は立つ場所が日ごとに公園や道の中を動き、固定の場所のカードにできないので、1日ずつ探した答え（期限あり）を配る。
 * 日付以外の条件が1つでも違う、規則（検索に効くコードとデータ）の版が違う、読めない、確かに答えられない時は null を返し、今までどおり探す。
 * 読み込みと照合だけ。画面・保存に触れない。 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AstroNotesPreparedAnswers=api;})(globalThis,function(){
'use strict';
const Core=globalThis.AstroNotes||(()=>{throw Error('astronotes-core.js must load first');})(),FORMAT=2;
// requestKey（generic-search.js）の並び。0は利用者のIDなので空にし、11は日付なので別に取り出す。
const OWNER=0,TIME=11,DAY=86400000;
function conditions(requestKey){
 const parts=JSON.parse(requestKey),time=parts[TIME];if(time?.kind!=='day'||!Number.isFinite(time.at))return null;
 parts[OWNER]='';parts[TIME]={...time,at:0};
 return {body:parts[1],targetId:parts[2]?.id,start:time.at,key:JSON.stringify(parts)};
}
// 1日ずつ探した答え。今の営業時間で入れない候補があれば、ほかの時刻や場所を探し直す必要があるので答えない。
function dayCards(file){
 if(file?.format!==FORMAT||!Array.isArray(file.result?.rows))return null;
 return {answer:({body,start,accept=()=>true})=>file.body!==body||file.start!==start||!file.result.rows.every(row=>row.event?.at>=start&&row.event.at<start+DAY&&accept(row)===true)?null
  :{...file.result,preparedOn:file.preparedOn}};
}
// open(file): 届いたカードから {answer({body,start,accept})} を作る。1つの対象のカードは一度だけ読み、どの日にも使う。
function create({load,open,rules,fetchImpl=(typeof fetch==='function'?fetch.bind(globalThis):null),base='data/candidate-places/',timeoutMs=8000}={}){
 const opened=new Map();
 async function read(name,hash,signal,make){
  const r=await fetchImpl(base+name+'.json.gz?v='+hash,{signal});if(!r.ok)throw Error('place-cards');
  const bytes=await r.arrayBuffer();if(!(await Core.Digest.sha256Hex(bytes)).startsWith(hash))throw Error('place-cards-version');
  const cards=make(JSON.parse(await decompressCandidateBytes(bytes).text()));if(!cards)throw Error('place-cards-format');return cards;
 }
 async function cardsFor(requestKey,signal){
  const wanted=conditions(requestKey);if(!wanted||!rules)return null;
  const index=await load('candidate-places/index.json');if(index?.format!==FORMAT||index.rules!==rules)return null;
  const own=index.targets?.[wanted.targetId];if(!own||own.keys?.[wanted.body]!==wanted.key)return null;
  const day=own.days?Math.round((wanted.start-own.first)/DAY):null,hash=own.days?own.days[wanted.body]?.[day]:own.hash;if(!hash)return null;
  const held=opened.get(hash)||await read(own.days?wanted.targetId+'/'+wanted.body+'-'+Core.Jst.date(wanted.start):wanted.targetId,hash,signal,own.days?dayCards:open);if(!own.days)opened.set(hash,held);
  return {wanted,cards:held};
 }
 // 電波が悪い所で待たせ続けない。間に合わなければ今までどおり探す。
 // before: 候補を絞るのに要る情報（営業時間）の読み込み。カードと同時に待ち、読めなければ答えない。
 async function find(requestKey,signal,accept,before=async()=>{}){
  if(signal?.aborted)return null;const own=new AbortController();let timer,stop;
  const givenUp=new Promise(done=>{stop=()=>{own.abort();done(null);};timer=setTimeout(stop,timeoutMs);});signal?.addEventListener('abort',stop,{once:true});
  try{
   const ready=await Promise.race([Promise.all([cardsFor(requestKey,own.signal),before()]).then(([cards])=>cards),givenUp]);if(!ready||signal?.aborted)return null;
   const result=ready.cards.answer({body:ready.wanted.body,start:ready.wanted.start,accept});
   return result&&{...result,requestKey,rows:result.rows.map(row=>({...row,requestKey}))};
  }catch(e){if(signal?.aborted)return null;throw e;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
 }
 return {find};
}
return {FORMAT,conditions,create,dayCards};
});
