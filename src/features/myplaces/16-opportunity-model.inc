// 2026-11-13 重なる日は天体と対象で絞る（ユーザー「この撮影地点より対象で絞れた方がいいんじゃないの」。10/26採用の方向性「自分の撮影地点と撮りたい対象から次の撮影機会を見つける」）。
// 地点は撮影地点の一覧の「重なる日」から来たときだけ placeId で1つに絞り、一覧の上の「〇〇から ×」で外す。対象は撮影地点の一覧の絞り込みと引き継ぐ
let opportunityPermittedBodies=[],opportunityPlaces=[],opportunityTargets=[],opportunityTargetSync=null,opportunityPicker=null,opportunityNotice='';
let opportunityFilters={date:opportunityDateAt(Date.now()),bodies:['sun','moon'],allBodies:false,targets:[],allTargets:true,placeId:''},opportunityRestore=null,opportunityRestoreUntil=0;
const opportunityCache=new Map();
let opportunityPairMemo=null;
const opportunityListSettings=()=>geometricOpportunitySettings({targetHeights:store.get('sorami.aimHeightsOwner',null)===auth?.loginId?store.get('sorami.aimHeights',{}):{}});
let opportunityListSettingsKey=JSON.stringify(opportunityListSettings());
// Server and device lists both use the geometric candidate model. The
// appearance view applies this device's refraction when a row is opened.
const opportunityAirKey=()=>JSON.stringify(opportunityListSettings());
const opportunityAllowed=()=>!!auth?.token&&toolAllowed('records');
const opportunityActive=()=>opportunityAllowed()&&!document.hidden&&!el('recordsView')?.hidden&&el('recordsView')?.dataset.tab==='opportunities';
let opportunityApplyingPreferences=false,opportunityWarmupKey='',opportunityWarmupFlight=null;
const opportunityServer=createServerOpportunityPreferences({
 api:(...args)=>apiTransport(...args),getSession:()=>[auth?.token,auth?.loginId,accessState.generation],canUse:opportunityAllowed,
 getSettings:opportunityListSettings,
 applySettings:settings=>{opportunityApplyingPreferences=true;try{store.set('sorami.aimHeights',settings.targetHeights??{});store.set('sorami.aimHeightsOwner',auth?.loginId??null);opportunityListSettingsKey=JSON.stringify(opportunityListSettings());}finally{opportunityApplyingPreferences=false;}},
 sync:async()=>{await accountSync().syncNow();if(syncError||pushQueue.length)throw Error('記録を同期できていません。通信を確認して再試行してください。');}
});
function opportunityWarmup(){
 opportunityGeometryHook();
 if(opportunityAllowed()&&!document.hidden&&opportunityServer.state.enabled===false)opportunityDeviceBackground();
 if(!opportunityAllowed()||document.hidden||opportunityWarmupFlight)return;
 const key=JSON.stringify([auth?.token,auth?.loginId,accessState.generation,opportunityDateAt(Date.now()),opportunityAirKey(true),version]);
 if(opportunityWarmupKey===key)return;opportunityWarmupKey=key;
 const owner=auth.token,generation=accessState.generation,revision=version;
 opportunityWarmupFlight=(async()=>{try{
  const prefs=await opportunityServer.ready();
  const live=()=>owner===auth?.token&&generation===accessState.generation&&opportunityAllowed()&&!document.hidden;
  if(!live())return;
  if(!prefs.enabled){opportunityDeviceBackground();return;}
  const signature=opportunitySignature(),current=()=>live()&&version===revision;
  const {pairs}=opportunityPairSet(signature,['sun','moon']);
  const result=await opportunityFilterOrbit(pairs,current);
  if(result?.remaining.length&&!result.excluded.length&&signature===opportunitySignature()){
   await apiTransport('POST','/overlaps/ensure',{environment:'trial',intent:'background',startDay:opportunityDateAt(Date.now()),bodies:['sun','moon'],placeIds:null,sourceRev:prefs.sourceRev});
  }
 }catch{/* The visible list reports failures and offers retry. */}
 finally{opportunityWarmupFlight=null;if(opportunityActive())renderOpportunities();else if(version!==revision)setTimeout(opportunityWarmup,0);}
 })();
}
