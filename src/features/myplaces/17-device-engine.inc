// Device geometric engine: the same extracted bundle as the server, in a
// hidden same-origin frame. Complete results persist per account, engine,
// settings, pair and day, so closing the app resumes from the next pair.
const opportunityDeviceStats={hits:0,solves:0,failures:0,solveMs:0,frameMs:0,background:0};
globalThis.AstroNotesOverlapStats=opportunityDeviceStats;
let opportunityFrame=null,opportunityFrameSeq=0,opportunityDb=null,opportunityBackgroundFlight=null;
const opportunityDeviceQueue={high:[],low:[],running:0};
let recordDiscoveryBusy=0;
const opportunityDeviceFlights=new Map();
function opportunityFrameOpen(){
 if(opportunityFrame)return opportunityFrame.ready;
 const frame=document.createElement('iframe'),calls=new Map(),began=performance.now();
 frame.hidden=true;frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;
 frame.src='overlap-calculation.html?v='+(document.querySelector('meta[name="app-version"]')?.content||'0');
 const state={frame,calls,engine:null};
 state.ready=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('calculation frame unavailable')),60000);
  state.listener=event=>{
   const message=event.data;if(event.source!==frame.contentWindow||event.origin!==location.origin||message?.type!=='astronotes-overlap')return;
   if('ready' in message){clearTimeout(timer);opportunityDeviceStats.frameMs=Math.round(performance.now()-began);
    if(message.ready&&/^[a-f0-9]{64}$/.test(message.engine||'')){state.engine=message.engine;state.cancellation=message.cancellation===true;resolve(state);}else reject(Error('calculation engine unavailable'));return;}
   const call=calls.get(message.id);if(!call)return;calls.delete(message.id);
   if(message.error)call.reject(Error(message.error));else call.resolve(message.result);
  };
  addEventListener('message',state.listener);
 });
 state.ready.catch(()=>{if(opportunityFrame===state)opportunityFrameClose();});
 opportunityFrame=state;document.body.append(frame);return state.ready;
}
function opportunityFrameClose(){
 const state=opportunityFrame;if(!state)return;opportunityFrame=null;removeEventListener('message',state.listener);state.frame.remove();
 for(const call of state.calls.values())call.reject(Error('calculation frame closed'));state.calls.clear();
}
// The frame runs one check at a time. A check that never settles would hold
// every later one, so it is abandoned with its frame and reported unchecked.
function opportunityCalculationCall(calls,id,message,send,close,isCurrent){
 if(!isCurrent())return Promise.reject(Error('calculation-cancelled'));
 return new Promise((resolve,reject)=>{
  let watcher,done=false;
  const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(watcher);calls.delete(id);fn(value);};
  const timer=setTimeout(close,120000);
  calls.set(id,{resolve:value=>finish(resolve,value),reject:error=>finish(reject,error)});
  const watch=()=>{
   if(done)return;
   if(!isCurrent()){
    try{send({type:'astronotes-overlap',id,op:'cancel'});}catch{/* A closed engine has no remaining work to cancel. */}
    finish(reject,Error('calculation-cancelled'));return;
   }
   watcher=setTimeout(watch,40);
  };
  try{send(message);watch();}catch(error){finish(reject,error);}
 });
}
async function opportunityFrameSolve(input,op='solve',isCurrent=()=>true){
 const state=await opportunityFrameOpen(),id=++opportunityFrameSeq;
 const send=message=>{if(message.op!=='cancel'||state.cancellation)state.frame.contentWindow.postMessage(message,location.origin);};
 return opportunityCalculationCall(state.calls,id,{type:'astronotes-overlap',id,op,input},send,()=>{if(opportunityFrame===state)opportunityFrameClose();},isCurrent);
}
// 2026-11-09 Where the browser can decode terrain tiles off the main thread,
// the same engine runs in several workers and checks pairs in parallel. The
// frame remains the path for older browsers and for test fixtures, which
// substitute functions inside it (AstroNotesOverlapEngine='frame').
let opportunityWorkers=null,opportunityWorkerSeq=0,opportunityEngineMode=null;
function opportunityWorkerCount(){
 if(globalThis.AstroNotesOverlapEngine==='frame'||typeof Worker!=='function'||typeof OffscreenCanvas!=='function'||typeof createImageBitmap!=='function')return 0;
 const cores=Number(navigator.hardwareConcurrency)||2;return Math.max(1,Math.min(3,cores-1));
}
function opportunityWorkersOpen(){
 if(opportunityWorkers)return opportunityWorkers.ready;
 const count=opportunityWorkerCount(),began=performance.now(),url='overlap-calculation-worker.js?v='+(document.querySelector('meta[name="app-version"]')?.content||'0');
 const pool={slots:[],engine:null};
 pool.ready=Promise.all(Array.from({length:count},()=>new Promise((resolve,reject)=>{
  const worker=new Worker(url),slot={worker,calls:new Map(),engine:null};pool.slots.push(slot);
  const timer=setTimeout(()=>reject(Error('calculation worker unavailable')),60000);
  worker.onmessage=event=>{
   const message=event.data;if(message?.type!=='astronotes-overlap')return;
   if('ready' in message){clearTimeout(timer);if(message.ready&&/^[a-f0-9]{64}$/.test(message.engine||'')){slot.engine=message.engine;slot.cancellation=message.cancellation===true;resolve(slot);}else reject(Error('calculation engine unavailable'));return;}
   const call=slot.calls.get(message.id);if(!call)return;slot.calls.delete(message.id);
   if(message.error)call.reject(Error(message.error));else call.resolve(message.result);
  };
  worker.onerror=event=>{event.preventDefault?.();clearTimeout(timer);reject(Error('calculation worker failed'));if(opportunityWorkers===pool)opportunityWorkersClose();};
 }))).then(slots=>{
  if(new Set(slots.map(slot=>slot.engine)).size!==1)throw Error('calculation engines differ');
  pool.engine=slots[0].engine;opportunityDeviceStats.frameMs=Math.round(performance.now()-began);opportunityDeviceStats.workers=slots.length;return pool;
 });
 pool.ready.catch(()=>{if(opportunityWorkers===pool)opportunityWorkersClose();});
 opportunityWorkers=pool;return pool.ready;
}
function opportunityWorkersClose(){
 const pool=opportunityWorkers;if(!pool)return;opportunityWorkers=null;
 for(const slot of pool.slots){slot.worker.terminate();for(const call of slot.calls.values())call.reject(Error('calculation worker closed'));slot.calls.clear();}
}
async function opportunityWorkerSolve(input,op='solve',fixed=null,isCurrent=()=>true){
 const pool=await opportunityWorkersOpen(),slot=Number.isInteger(fixed)?pool.slots[fixed%pool.slots.length]:pool.slots.reduce((a,b)=>b.calls.size<a.calls.size?b:a),id=++opportunityWorkerSeq;
 const send=message=>{if(message.op!=='cancel'||slot.cancellation)slot.worker.postMessage(message);};
 return opportunityCalculationCall(slot.calls,id,{type:'astronotes-overlap',id,op,input},send,()=>{if(opportunityWorkers===pool)opportunityWorkersClose();},isCurrent);
}
// Workers first; if they cannot start here, the frame for the rest of the session.
async function opportunityEngineOpen(){
 if(opportunityEngineMode===null)opportunityEngineMode=opportunityWorkerCount()?'workers':'frame';
 if(opportunityEngineMode==='workers'){try{return await opportunityWorkersOpen();}catch{opportunityEngineMode='frame';}}
 return opportunityFrameOpen();
}
const opportunityEngineSlots=()=>opportunityEngineMode==='workers'&&opportunityWorkers?Math.max(1,opportunityWorkers.slots.length):1;
function opportunityEngineSolve(input,op='solve',slot=null,isCurrent=()=>true){return opportunityEngineMode==='workers'?opportunityWorkerSolve(input,op,slot,isCurrent):opportunityFrameSolve(input,op,isCurrent);}
