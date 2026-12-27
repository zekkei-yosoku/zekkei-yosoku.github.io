// ページの未処理エラーを集める。読み直し・移動の最中に WebKit が出す「取り消しの報告」だけは除く。
// WebKit は、読み直しで止めた fetch（「… due to access control checks.」）と Cache Storage
// （「Context is stopped」）を、アプリが catch していても Playwright の pageerror として報告する
// （2026-12-09 に最小のページで再現）。利用者には見えず、移動の外で出たものは今までどおり失敗にする。
const UNLOAD_NOISE=/^Context is stopped$|due to access control checks\.$/;
// page.reload・page.goto をその場で包むので、検査の中の読み直しはそのまま書ける（2026-12-20 読み直す検査10本へ広げた）。
function collectPageErrors(page,errors=[]){
 let leaving=0;
 page.on('pageerror',e=>{if(leaving&&UNLOAD_NOISE.test(e.message))return;errors.push(e.message);});
 for(const name of ['reload','goto']){const original=page[name].bind(page);page[name]=async(...a)=>{leaving++;try{return await original(...a);}finally{leaving--;}};}
 return errors;
}
function watchPageErrors(page){
 const errors=collectPageErrors(page);
 return {errors,reload:o=>page.reload(o),goto:(u,o)=>page.goto(u,o)};
}
module.exports={collectPageErrors,watchPageErrors,UNLOAD_NOISE};
