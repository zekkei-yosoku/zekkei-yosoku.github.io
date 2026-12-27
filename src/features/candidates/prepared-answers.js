/* 前もって探した答え（data/candidate-answers/、tools/build-candidate-answers.cjs が作る）を、同じ条件の検索の結果として読み出す。
 * 2026-12-28 ユーザー「太陽の条件も30秒以内にして」: 1日分の検索はiPhone 15で224秒かかり、計算の工夫では30秒に届かないため。
 * 条件が1つでも違う、規則（検索に効くコードとデータ）の版が違う、読めない時は null を返し、今までどおり探す。画面・保存に触れない。 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AstroNotesPreparedAnswers=api;})(globalThis,function(){
'use strict';
const Core=globalThis.AstroNotes||(()=>{throw Error('astronotes-core.js must load first');})(),FORMAT=1;
// requestKey（generic-search.js）の並び。0は利用者のIDなので空にし、11は日付なので索引の側で持つ。
const OWNER=0,TIME=11;
function conditions(requestKey){
 const parts=JSON.parse(requestKey),time=parts[TIME];if(time?.kind!=='day'||!Number.isFinite(time.at))return null;
 parts[OWNER]='';parts[TIME]={...time,at:0};
 return {body:parts[1],targetId:parts[2]?.id,date:Core.Jst.date(time.at),key:JSON.stringify(parts)};
}
// visibility（見通しを確かめた光線の記録）は探した後に読む所が無く、容量の6割を占めるので配らない。
function pack({key,result},preparedOn){
 const {requestKey:_key,cached:_cached,...rest}=result,{key:own,date}=conditions(key);
 return {format:FORMAT,preparedOn,key:own,date,result:{...rest,rows:result.rows.map(({requestKey:_k,visibility:_v,...row})=>row)}};
}
function unpack(file,requestKey){
 const wanted=conditions(requestKey),start=Date.parse(wanted?.date+'T00:00:00+09:00');
 if(file?.format!==FORMAT||!Array.isArray(file.result?.rows)||file.key!==wanted?.key||file.date!==wanted.date)return null;
 if(!file.result.rows.every(row=>row.event?.at>=start&&row.event.at<start+86400000))return null;
 return {...file.result,preparedOn:file.preparedOn,requestKey,rows:file.result.rows.map(row=>({...row,requestKey}))};
}
function create({load,rules,fetchImpl=(typeof fetch==='function'?fetch.bind(globalThis):null),base='data/candidate-answers/',timeoutMs=8000}={}){
 async function read(requestKey,signal){
  const wanted=conditions(requestKey);if(!wanted||!rules)return null;
  const index=await load('candidate-answers/index.json');
  if(index?.format!==FORMAT||index.rules!==rules)return null;
  const set=index.sets?.[wanted.targetId+'-'+wanted.body],hash=set?.key===wanted.key?set.days[wanted.date]:null;if(!hash)return null;
  const r=await fetchImpl(base+wanted.targetId+'-'+wanted.body+'/'+wanted.date+'.json.gz?v='+hash,{signal});if(!r.ok)throw Error('prepared-answer');
  const bytes=await r.arrayBuffer();if(!(await Core.Digest.sha256Hex(bytes)).startsWith(hash))throw Error('prepared-answer-version');
  return unpack(JSON.parse(await decompressCandidateBytes(bytes).text()),requestKey);
 }
 // 電波が悪い所で待たせ続けない。間に合わなければ今までどおり探す。
 async function find(requestKey,signal){
  const own=new AbortController(),stop=()=>own.abort();let timer;if(signal?.aborted)return null;signal?.addEventListener('abort',stop,{once:true});
  try{return await Promise.race([read(requestKey,own.signal),new Promise(done=>{timer=setTimeout(()=>{own.abort();done(null);},timeoutMs);})]);}
  catch(e){if(signal?.aborted)return null;throw e;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
 }
 return {find};
}
return {FORMAT,conditions,pack,unpack,create};
});
