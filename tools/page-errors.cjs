// ページの未処理エラーを集める。読み直し・移動の最中に WebKit が出す「取り消しの報告」だけは除く。
// WebKit は、読み直しで止めた fetch（「… due to access control checks.」）と Cache Storage
// （「Context is stopped」）を、アプリが catch していても Playwright の pageerror として報告する
// （2026-12-09 に最小のページで再現）。利用者には見えず、移動の外で出たものは今までどおり失敗にする。
const UNLOAD_NOISE=/^Context is stopped$|due to access control checks\.$/;
function watchPageErrors(page){
 const errors=[];let leaving=0;
 page.on('pageerror',e=>{if(leaving&&UNLOAD_NOISE.test(e.message))return;errors.push(e.message);});
 const during=fn=>async(...a)=>{leaving++;try{return await fn(...a);}finally{leaving--;}};
 return {errors,reload:during(o=>page.reload(o)),goto:during((u,o)=>page.goto(u,o))};
}
module.exports={watchPageErrors,UNLOAD_NOISE};
