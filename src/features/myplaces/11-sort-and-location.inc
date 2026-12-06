// Trial-only display order for registered places. favorites/records stay in stored order.
const recordSort=createRecordSort({distanceKm:(a,b,c,d)=>AstroNotesTerrain.distanceKm(a,b,c,d)});
const RECORD_SORT_KEY='sorami.placeSort';
// The device location is session-only and separate from the observer.
const recordSortState={origin:null,shown:null,pending:false,request:0,status:''};
function recordSortChoice(){const v=store.get(RECORD_SORT_KEY,recordSort.DEFAULT);return recordSort.valid(v)?v:recordSort.DEFAULT;}
function recordSortShown(){
 const choice=recordSortChoice();
 if(choice==='near'&&!recordSortState.origin&&typeof myPos!=='undefined'&&recordSort.point(myPos)&&Date.now()-myPos.at<120000)recordSortState.origin={latitude:myPos.latitude,longitude:myPos.longitude};
 if(choice!=='near'||recordSortState.origin)return choice;
 return recordSortState.shown&&recordSortState.shown!=='near'?recordSortState.shown:recordSort.DEFAULT;
}
function sortRecordPlaces(places){const mode=recordSortShown();recordSortState.shown=mode;return recordSort.sort(places,mode,recordSortState.origin);}
function recordSortRefresh(id,rerender){
 const had=document.activeElement?.id===id&&document.activeElement._sortKeyboard===true;rerender();
 if(had){const next=document.getElementById(id);if(next){next._sortKeyboard=true;next.focus({preventScroll:true});}}
}
function chooseRecordSort(mode,id,rerender){
 const request=++recordSortState.request;recordSortState.status='';recordSortState.pending=false;
 if(!recordSort.valid(mode))mode=recordSort.DEFAULT;
 if(mode!=='near'){store.set(RECORD_SORT_KEY,mode);recordSortState.shown=mode;recordSortRefresh(id,rerender);return;}
 const fail=()=>{if(request!==recordSortState.request)return;recordSortState.pending=false;recordSortState.status='現在地を取得できませんでした';recordSortRefresh(id,rerender);};
 if(!navigator.geolocation||typeof locateMe!=='function'){fail();return;}
 recordSortState.pending=true;recordSortState.status='現在地を取得中…';recordSortRefresh(id,rerender);
 locateMe().then(pos=>{
  if(request!==recordSortState.request)return;
  if(!recordSort.point(pos)){fail();return;}
  recordSortState.origin={latitude:pos.latitude,longitude:pos.longitude};recordSortState.pending=false;recordSortState.status='';
  store.set(RECORD_SORT_KEY,'near');recordSortState.shown='near';recordSortRefresh(id,rerender);
 },fail);
}
function recordSortControl(id,rerender){
 const select=document.createElement('select');select.className='fav-in record-sort-select';select.id=id;select.setAttribute('aria-label','並び順');
 for(const o of recordSort.options)select.append(new Option(o.label,o.value));
 const choice=recordSortChoice(),shown=recordSortShown();
 select.value=recordSortState.pending?'near':recordSortState.status?shown:choice;
 // Focusing a replacement select during a touch change reopens the native iOS picker.
 // Keep keyboard navigation across redraws, including the asynchronous location result.
 select._sortKeyboard=false;select.onkeydown=select.onkeyup=()=>{select._sortKeyboard=true;};select.onpointerdown=()=>{select._sortKeyboard=false;};
 select.onchange=()=>{if(!select._sortKeyboard)select.blur();chooseRecordSort(select.value,id,rerender);};
 const nodes=[select];
 if(choice==='near'&&shown!=='near'&&!recordSortState.pending&&!recordSortState.status){const locate=document.createElement('button');locate.type='button';locate.className='chip record-sort-locate';locate.id=id+'Locate';locate.textContent='現在地で並べる';
 locate.onclick=()=>chooseRecordSort('near',id,rerender);nodes.push(locate);}
 if(recordSortState.status){const status=document.createElement('p');status.className='tiny record-sort-status';status.id=id+'Status';status.setAttribute('role','status');status.textContent=recordSortState.status;nodes.push(status);}
 return nodes;
}

const createOpportunityScan=function createOpportunityScan({pairs,start,end,notBefore=start,pageRows=Infinity,solve,isCurrent,ahead=()=>1,onStart=()=>{},onProgress=()=>{},onDay=()=>{},yieldTask=()=>new Promise(r=>setTimeout(r,0))}){
 const dayMs=86400000;
 const state={day:start,end,rowLimit:pageRows,index:0,checked:0,total:Math.ceil((end-start)/dayMs)*pairs.length,through:start,rows:[],pending:[],failures:[],done:false,running:false,cancelled:false};
 const seen=new Set(),flights=new Map();
 const started=(day,index)=>{const key=day+':'+index;if(!flights.has(key)){let p;try{p=Promise.resolve(solve(pairs[index],day,isCurrent));}catch(error){p=Promise.reject(error);}p.catch(()=>{});flights.set(key,p);}return flights.get(key);};
 async function advance(){
  if(state.running||state.done||state.cancelled)return state;
  state.running=true;
  try{
   onStart(state);
   if(!pairs.length){state.done=true;state.through=state.end;onDay(state);return state;}
   while(state.day<state.end){
    if(!isCurrent()){state.cancelled=true;return state;}
    const pair=pairs[state.index];let result;
    for(let k=state.index,last=Math.min(pairs.length,state.index+Math.max(1,ahead()|0));k<last;k++)started(state.day,k);
    const flight=started(state.day,state.index);flights.delete(state.day+':'+state.index);
    try{result=await flight;}catch(error){if(!isCurrent()){state.cancelled=true;return state;}result={rows:[],failed:1};}
    if(!isCurrent()||result?.cancelled){state.cancelled=true;return state;}
    if(result?.failed)state.failures.push({pairId:pair.id,day:state.day});
    for(const row of result?.rows||[]){
     const at=row.event?.at;
     if(!Number.isFinite(at)||at<Math.max(state.day,notBefore)||at>=Math.min(state.end,state.day+dayMs))continue;
     const id=JSON.stringify([pair.id,at,row.place?.latitude,row.place?.longitude,row.place?.groundManualM,row.place?.eyeHeightAGL]);
     if(seen.has(id))continue;seen.add(id);state.pending.push({...row,id,pairId:pair.id,body:pair.body,target:pair.target,sourcePlaceId:pair.sourcePlaceId});
    }
    state.checked++;state.index++;
    if(state.index===pairs.length){
     state.pending.sort((a,b)=>a.event.at-b.event.at||a.place.name.localeCompare(b.place.name,'ja')||a.target.name.localeCompare(b.target.name,'ja'));
     state.rows.push(...state.pending);state.pending=[];state.day+=dayMs;state.index=0;state.through=state.day;
     if(state.rows.length>=state.rowLimit){state.end=Math.min(state.end,state.day);state.total=state.checked;}
     onDay(state);
    }
    onProgress(state);
    if(state.day>=state.end){state.done=true;return state;}
    await yieldTask();
    if(!isCurrent()){state.cancelled=true;return state;}
   }
   state.done=true;return state;
  }finally{state.running=false;}
 }
 function extend(end,rows=pageRows){
  if(!state.done||state.running||state.cancelled||!pairs.length||!Number.isFinite(end)||end<=state.day)return false;
  state.end=end;state.rowLimit=state.rows.length+rows;state.done=false;
  state.total=state.checked+Math.ceil((end-state.day)/dayMs)*pairs.length;
  return true;
 }
 return {state,advance,extend};
};
const createRecordSearchCache=function createRecordSearchCache({limit=768,copy=structuredClone}={}){
 const results=new Map(),jobs=new Map(),cancelled=()=>({rows:[],failed:0,cancelled:true});
 const stats={hits:0,solves:0,joins:0};
 async function read(key,solve,current){
  if(!current())return cancelled();
  if(results.has(key)){const value=results.get(key);results.delete(key);results.set(key,value);stats.hits++;return copy(value);}
  let job=jobs.get(key);
  // An obsolete caller may still await I/O. It cannot hold a new search open.
  if(job&&![...job.watchers].some(w=>w()))job=null;
  const joined=!!job;
  if(job)stats.joins++;
  else{
   job={watchers:new Set()};jobs.set(key,job);
   const live=()=>[...job.watchers].some(w=>w());
   job.promise=Promise.resolve().then(()=>{if(!live())return cancelled();stats.solves++;return solve(live);}).then(value=>{
    if(live()&&!value.cancelled&&!value.failed&&!value.issues?.length&&value.rows.length<=256){results.set(key,copy(value));while(results.size>limit)results.delete(results.keys().next().value);}
    return value;
   }).finally(()=>{if(jobs.get(key)===job)jobs.delete(key);});
  }
  const watch=()=>current();job.watchers.add(watch);
  try{const value=await job.promise;if(!current())return cancelled();return joined&&value.cancelled?read(key,solve,current):copy(value);}
  finally{job.watchers.delete(watch);}
 }
 return {read,stats};
};
