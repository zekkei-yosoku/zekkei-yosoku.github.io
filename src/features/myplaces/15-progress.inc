// Use the forecast's existing mascot, speech bubble, track and motion rules.
function showRecordProgress(host,label,unit='件'){
 const element=(tag,cls)=>{const n=document.createElement(tag);n.className=cls;return n;};
 const node=element('div','note-wait record-search-progress'),character=element('span','note-wait-character'),bubble=element('div','note-wait-message'),headline=element('span','record-progress-title'),count=element('span','record-progress-count'),bar=element('div','note-progress'),
 fill=element('span','note-progress-fill');
 character.setAttribute('aria-hidden','true');count.setAttribute('aria-hidden','true');fill.setAttribute('aria-hidden','true');
 bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','検索の進捗');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');
 bar.append(fill);bubble.append(headline,count,bar);node.append(character,bubble);host.replaceChildren(node);
 let last='';
 function update(n,total,message=label){
  const known=Number.isInteger(n)&&Number.isInteger(total)&&total>0&&n>=0&&n<=total,key=[n,total,message].join('|');if(last===key)return;last=key;
  if(headline.textContent!==message)headline.textContent=message;
  count.textContent=known?' '+n+' / '+total+unit:'';
  if(known)bar.setAttribute('aria-valuetext',n+' / '+total+unit);else bar.removeAttribute('aria-valuetext');
  if(known&&n>0){const percent=Math.min(99,Math.floor(n/total*100));bar.removeAttribute('data-indeterminate');bar.setAttribute('aria-valuenow',String(percent));fill.style.transform='scaleX('+percent/100+')';}
  else{bar.setAttribute('data-indeterminate','');bar.removeAttribute('aria-valuenow');fill.style.removeProperty('transform');}
 }
 update(0,0);return {node,update};
}
function recordSearchReset(){
 if(recordSearchSession&&!recordSameScope(recordSearchSession.scope,recordSearchScope()))recordSearchSession=null;
 if(recordIndexMemo&&!recordSameScope(recordIndexMemo.scope,[auth?.token,auth?.loginId,accessState.generation,version]))recordIndexMemo=null;
}

// This code runs inside the existing MyPlacesUI closure in the trial only.
const opportunityDateAt=at=>new Date(at+32400000).toISOString().slice(0,10);
const opportunityBounds=date=>{const [y,m,d]=date.split('-').map(Number),start=Date.UTC(y,m-1,d)-32400000;return [start,start+86400000];};
const opportunityPageRows=8;
const opportunityPageEnd=start=>Math.max(start,Math.min(aimCandidateSearchEnd(),start+7*DAY));
let opportunityDateChosen=false;
let opportunityEntry=null;
let opportunityOwner=null,opportunityOwnerId=null,opportunityEpoch=AstroNotesLibrary.gate(),opportunityJob=null,opportunityHost=null,opportunityDom=null,opportunityReturn=null,opportunityOpenSeq=AstroNotesLibrary.gate(),opportunityInputEpoch=AstroNotesLibrary.gate();
