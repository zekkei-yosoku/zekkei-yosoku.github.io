// As many checks run at once as the engine has workers (one for the frame).
function opportunityDevicePump(){
 const q=opportunityDeviceQueue;
 while(q.running<opportunityEngineSlots()){
  // 探す's registered-place search goes first: background days wait while it runs.
  const item=q.high.shift()||(recordDiscoveryBusy?null:q.low.shift());if(!item)return;item.start();q.running++;
  Promise.resolve().then(item.work).then(item.resolve,item.reject).finally(()=>{q.running--;opportunityDevicePump();});
 }
}
// One (pair, day) check. Rows carry the current labels on a stored hit,
// since labels are not part of the calculation key.
async function opportunityDeviceSolve(pair,day,{priority='high',isCurrent=()=>true}={}){
 const owner=auth?.loginId,token=auth?.token,generation=accessState.generation;
 const reader=()=>isCurrent()&&owner===auth?.loginId&&token===auth?.token&&generation===accessState.generation;
 if(!owner)return {rows:[],failed:1};if(!reader())return {rows:[],cancelled:true};
 const state=await opportunityEngineOpen(),settings=opportunityListSettings();
 const key=await opportunityDigest(['astronotes.device-overlap.v1',state.engine,owner,(auth?.tools||[]).slice().sort(),settings,opportunitySemantic(pair),opportunityDateAt(day)]);
 if(!reader())return {rows:[],cancelled:true};
 const relabel=rows=>rows.map(row=>({...row,place:{...row.place,name:pair.place.name},target:pair.target}));
 let flight=opportunityDeviceFlights.get(key);
 if(flight&&(flight.token!==token||flight.generation!==generation))flight.cancelled=true;
 // Once cancellation was sent, new readers start after the old job has settled.
 if(flight?.cancelled){await flight.promise.catch(()=>{});return reader()?opportunityDeviceSolve(pair,day,{priority,isCurrent}):{rows:[],cancelled:true};}
 if(!flight){
  flight={readers:new Set([reader]),token,generation,priority,cancelled:false,promise:null};
  const live=()=>{
   if(flight.cancelled)return false;
   for(const current of flight.readers)if(current())return true;
   flight.cancelled=true;return false;
  };
  flight.promise=(async()=>{
   const saved=await opportunityDbDo('readonly',store=>store.get(key)).catch(()=>null);
   if(!live())return {rows:[],cancelled:true};
   if(saved?.owner===owner&&saved.engine===state.engine){opportunityDeviceStats.hits++;return {rows:saved.rows,stored:true};}
   // Other bodies share the same geometry; keep its producer alive while any reader needs it.
   const turn=Object.keys((await opportunityGeometryFor(pair)).entries).length?null:await opportunityGeometryTurn(await opportunityGeometryId(pair));
   try{return await opportunityDeviceRun(flight.priority,async()=>{
    if(!live())return {rows:[],cancelled:true};
    const geometry=await opportunityGeometryFor(pair);if(!live())return {rows:[],cancelled:true};
    const began=performance.now(),result=await opportunityEngineSolve({...opportunityDeviceInput(pair,day),geometry:geometry.entries},'solve',null,live);
    if(!live())return {rows:[],cancelled:true};
    opportunityDeviceStats.solves++;opportunityDeviceStats.solveMs+=Math.round(performance.now()-began);
    if(result.geometry&&typeof result.geometry==='object'&&Object.keys(result.geometry).length){opportunityDeviceStats.geometry=(opportunityDeviceStats.geometry||0)+Object.keys(result.geometry).length;await opportunityGeometryKeep(geometry.id,result.geometry);}
    if(!live())return {rows:[],cancelled:true};
    if(result.status!=='complete'){opportunityDeviceStats.failures++;return {rows:result.rows||[],failed:1};}
    await opportunityDbDo('readwrite',store=>store.put({key,owner,engine:state.engine,day:opportunityDateAt(day),savedAt:Date.now(),rows:result.rows})).catch(()=>{});
    return {rows:result.rows};
   },flight,live);}finally{turn?.();}
  })().catch(error=>{if(error?.message==='calculation-cancelled')return {rows:[],cancelled:true};throw error;}).finally(()=>{if(opportunityDeviceFlights.get(key)===flight)opportunityDeviceFlights.delete(key);});
  opportunityDeviceFlights.set(key,flight);
 }else{flight.readers.add(reader);if(priority==='high')opportunityDevicePromote(flight);}
 let result;try{result=await flight.promise;}finally{flight.readers.delete(reader);}
 if(!reader())return {rows:[],cancelled:true};
 if(result.cancelled)return opportunityDeviceSolve(pair,day,{priority,isCurrent});
 return {...result,rows:relabel(result.rows)};
}
// While the app is in front, the next seven days of sun/moon pairs fill in
// behind whatever screen is open. A visible list always runs first.
function opportunityDeviceBackground(){
 if(opportunityBackgroundFlight)return;
 const owner=auth?.loginId,token=auth?.token,generation=accessState.generation;
 const live=()=>!document.hidden&&opportunityAllowed()&&owner===auth?.loginId&&token===auth?.token&&generation===accessState.generation&&opportunityServer.state.enabled===false;
 let restart=false;
 opportunityBackgroundFlight=(async()=>{
  try{
   const signature=opportunitySignature(),{pairs}=opportunityPairSet(signature,['sun','moon']),[start]=opportunityBounds(opportunityDateAt(Date.now()));
   const revision=version;
   const filtered=await opportunityFilterOrbit(pairs,()=>live()&&revision===version);
   if(!filtered||signature!==opportunitySignature()){restart=live();return;}
   if(!filtered.remaining.length)return;
   const state=await opportunityEngineOpen();await opportunityDbPrune(owner,state.engine);
   const tasks=[];for(let i=0;i<7;i++)for(const pair of filtered.remaining)tasks.push([pair,start+i*86400000]);
   let next=0;
   const lane=async()=>{
    for(let task;(task=tasks[next++]);){
     if(!live())return;if(signature!==opportunitySignature()){restart=true;return;}
     const result=await opportunityDeviceSolve(task[0],task[1],{priority:'low',isCurrent:live});
     if(!result.stored&&!result.cancelled)opportunityDeviceStats.background++;
     await recordSearchYield();
    }
   };
   await Promise.all(Array.from({length:opportunityEngineSlots()},lane));
   if(!restart&&live())void opportunityGeometryPrune();
  }catch{/* The visible list reports calculation failures. */}
  finally{opportunityBackgroundFlight=null;if(restart&&live())setTimeout(opportunityDeviceBackground,0);}
 })();
}
