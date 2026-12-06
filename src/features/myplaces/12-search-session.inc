// One in-memory calculation session for both registered-place screens.
let recordSearchSession=null,recordIndexMemo=null;
const recordSearchFrame=()=>{
 let yielded=performance.now(),pending=null,finish=null,timer=null,ticket=0;
 const wake=id=>{if(!pending||id!==ticket)return;const done=finish;finish=null;pending=null;if(timer!==null)clearTimeout(timer);timer=null;yielded=performance.now();done();};
 const channel=new MessageChannel();channel.port1.onmessage=e=>wake(e.data);
 // A mobile page can suspend while its posted task is still pending. Neither
 // all future searches nor foreground recovery may depend on that one task.
 const resume=()=>{if(typeof document==='undefined'||!document.hidden)wake(ticket);};
 if(typeof document!=='undefined')document.addEventListener('visibilitychange',resume);
 globalThis.addEventListener?.('pageshow',resume);globalThis.addEventListener?.('focus',resume);
 return ()=>{
  if(pending)return pending;if(performance.now()-yielded<8)return Promise.resolve();
  const id=++ticket;pending=new Promise(resolve=>{finish=resolve;});
  timer=setTimeout(()=>wake(id),50);channel.port2.postMessage(id);return pending;
 };
};
const recordSearchYield=recordSearchFrame();
const recordSearchScope=()=>[auth?.token,auth?.loginId,accessState.generation,version,JSON.stringify([auth?.tools,aimAirSettings]),AstroNotesAtmosphere.dataKey(),globalThis.AstroNotesTowerModels,globalThis.AstroNotesCityModels];
const recordSameScope=(a,b)=>a?.length===b.length&&a.every((v,i)=>v===b[i]);
function recordSearchIndex(){
 const scope=[auth?.token,auth?.loginId,accessState.generation,version];
 if(!recordSameScope(recordIndexMemo?.scope,scope)){
  const records=load(),groups=new Map(),shapes=shapeData();
  for(const record of records){
   let targets=groups.get(record.placeId);if(!targets){targets=new Map();groups.set(record.placeId,targets);}
   let group=targets.get(record.target.key);if(!group){group=[];targets.set(record.target.key,group);}group.push(record);
  }
  recordIndexMemo={scope,records,groups,shapes};
 }
 return recordIndexMemo;
}
function recordSearchShape(f,shapes){const r=shapes[f.id];return r&&r.latitude===f.latitude&&r.longitude===f.longitude?AstroNotesShooting.cleanShape(r.shape):null;}
function recordBounded(map,key,build,limit){
 if(map.has(key)){const value=map.get(key);map.delete(key);map.set(key,value);return value;}
 const value=build();map.set(key,value);while(map.size>limit)map.delete(map.keys().next().value);return value;
}
