require('./no-open-meteo.cjs');  // テストのブラウザから Open-Meteo へ出さない
// 概説書（Vault ドメイン/開発/AstroNotes/07_概説書）の 探す・月丼・人工衛星・記録・画面遷移（E/W/T/G/S/D/I/N/Z）を、2026-12-05 の全画面地図の画面で1つずつ確かめる。
// test-spec-items.cjs と違い、探すを開いた時に撮影条件を自動で開かない（開いた直後の状態も仕様のため）。
// APIはすべて偽の応答。権限のない道具の access と管理は実APIと同じ 403 を返す。実アカウント、実API、実機は見ていない。
//   SPEC_BASE=http://127.0.0.1:8992/ [SPEC_ONLY=E-1,W-3] [SPEC_OUT=結果.json] node tools/test-spec-map.cjs [chrome|webkit]
const {chromium,webkit}=require('playwright'),assert=require('assert/strict'),fs=require('fs');
const base=process.env.SPEC_BASE||'http://127.0.0.1:8992/',engine=process.argv[2]||'chrome',only=new Set((process.env.SPEC_ONLY||'').split(',').filter(Boolean));
const FULL=['diamond','pearl','tower','skymap','framing','plane','iss','records','multiscene'];
const USERS={guest:null,none:{tools:[],role:'user'},full:{tools:FULL,role:'user'}};
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const OBSERVER={name:'菅生ケ丘',latitude:35.5895,longitude:139.561,groundManualM:63,standAglM:1.5};
const FAV={id:'spec-1',name:'検査の地点',latitude:35.68,longitude:139.76,elevation:40,eyeHeightAGL:1.5,phenomena:['sunrise','sunset','moon']};
const OBS_KEY='sorami.observations.v1:spec',regOf=(key,name,latitude,longitude)=>({id:'reg-'+key,placeId:FAV.id,target:{key,name,latitude,longitude},registration:true,removed:false,result:'seen',date:'',note:'',observer:{latitude:FAV.latitude,longitude:FAV.longitude},createdAt:Date.parse('2026-10-01T12:00:00+09:00'),updatedAt:Date.parse('2026-10-01T12:00:00+09:00')});
const RECORDED={'sorami.favorites':JSON.stringify([FAV]),[OBS_KEY]:JSON.stringify([regOf('skytree','東京スカイツリー',35.710063,139.8107)])};
const DENY={skymap:'地図の利用が許可されていません'};
const items=[],spec=(id,name,user,route,fn,opts={})=>items.push({id,name,user,route,fn,opts});
const text=(p,s)=>p.locator(s).first().innerText();
const shown=(p,s)=>p.locator(s).first().isVisible();
const hasText=(s,...words)=>{for(const w of words)assert.ok(s.includes(w),`「${w}」がない`);};
const y=(p,s)=>p.locator(s).first().evaluate(e=>e.getBoundingClientRect().top);
const wait=(p,ms=400)=>p.waitForTimeout(ms);
const openDialog=p=>p.evaluate(()=>{const d=[...document.querySelectorAll('dialog[open]')].pop();if(!d)return null;const r=d.getBoundingClientRect();return {id:d.id,h:r.height,ih:innerHeight,text:d.innerText};});
const body=p=>p.evaluate(()=>document.body.innerText);
const ready=async p=>{await p.evaluate(async()=>{await startupSessionReady;await AstroNotesAssets.ensureModels();groundAt=async()=>63;});};
const setObserver=async p=>{await p.evaluate(o=>SkyMapUI.setObserver(o),OBSERVER);await p.waitForFunction(()=>!!SkyMapUI.selectionState()?.observer);await wait(p,600);};
const setTarget=async(p,id)=>{await p.evaluate(id=>SkyMapUI.setTarget(id),id);await wait(p,800);};
const both=async p=>{await ready(p);await setObserver(p);await setTarget(p,'skytree');await p.locator('#mapWsCardView',{hasText:'見え方'}).waitFor({timeout:15000});};
const fields=p=>shown(p,'#exploreConditions');
const openFields=async p=>{if(!await fields(p))await p.locator('#mapWsTitle').click();await p.locator('#exploreConditions').waitFor({state:'visible'});};
const sel=p=>p.evaluate(()=>{const s=SkyMapUI.selectionState();return {observer:s.observer?.name||null,target:s.target?.id||null};});
const when=p=>p.evaluate(()=>document.getElementById('skyMapCalendarOpen').innerText.replace(/\s+/g,'')+' '+document.getElementById('skyMapTime').value);
const explored=async p=>{const m=/(\d{4})\/(\d{2})\/(\d{2})まで探索済み/.exec(await body(p));return m?m.slice(1).join(''):null;};

// ---- 探す（入口と条件欄）
spec('E-1','開くと上部に☰・条件帯・天体・共有、地図と下部カード','full','#/explore',async p=>{await ready(p);for(const s of ['#toolsButton','#mapWsTitle','#mapWsBodyPicker','#mapWsShare','#mapWsCardView','#mapWsNewPlaces'])assert.ok(await shown(p,s),s);hasText(await text(p,'#mapWsTitle'),'撮影地点を選ぶ','対象を選ぶ');assert.ok(!await fields(p),'条件欄が開いている');});
spec('E-2','題名で条件欄をその場で開閉し、天体ボタンは欄の中へ集約','full','#/explore',async p=>{await ready(p);await p.locator('#mapWsTitle').click();await wait(p);assert.ok(await fields(p),'開かない');assert.equal(await openDialog(p),null,'ページで開いた');assert.ok(!await shown(p,'#mapWsBodyPicker'),'上部の天体が残る');assert.ok(await shown(p,'#skyMapBodyOpen'),'欄に天体がない');assert.equal(await p.locator('#mapWsTitle').getAttribute('aria-expanded'),'true');await p.locator('#mapWsTitle').click();await wait(p);assert.ok(!await fields(p),'閉じない');assert.ok(await shown(p,'#mapWsBodyPicker'),'天体が戻らない');});
spec('E-3','条件欄は天体→対象→重ね方→撮影地点→確定の順','full','#/explore',async p=>{await both(p);await openFields(p);const ys=[];for(const s of ['#skyMapBodyOpen','#skyMapTargetOpen','#skyMapAlignmentSummary','#skyMapChoose','#mapWsConfirmConditions'])ys.push(await y(p,s));assert.deepEqual([...ys].sort((a,b)=>a-b),ys,`順番 ${ys}`);});
spec('E-4','天体ボタンで天体シート、選ぶと閉じて描き直す','full','#/explore',async p=>{await ready(p);await p.locator('#mapWsBodyPicker').click();await wait(p);const d=await openDialog(p);assert.ok(d,'開かない');hasText(d.text,'太陽','月');await p.locator('dialog[open]').getByRole('button',{name:'月',exact:true}).first().click();await wait(p,800);assert.equal(await openDialog(p),null,'閉じない');hasText(await text(p,'#mapWsBodyPicker'),'月');assert.ok(/月の出|月の入/.test(await text(p,'#wsBodyRise')),'情報欄が月にならない');});
spec('E-5','対象欄で対象ページ、適用で対象が入る','full','#/explore',async p=>{await ready(p);await setObserver(p);await openFields(p);await p.locator('#skyMapTargetOpen').click();await wait(p);const d=await openDialog(p);assert.ok(d&&/対象を選ぶ/.test(d.text),'対象ページが開かない');await p.locator('dialog[open] .preview-body-choice',{hasText:'東京スカイツリー'}).first().click();await wait(p,200);await p.getByRole('button',{name:'選択を適用'}).click();await wait(p,800);assert.equal(await openDialog(p),null,'閉じない');assert.equal((await sel(p)).target,'skytree');hasText(await text(p,'#mapWsTitle'),'東京スカイツリー');});
spec('E-6','撮影地点欄で地点ページを開く','full','#/explore',async p=>{await ready(p);await openFields(p);await p.locator('#skyMapChoose').click();await wait(p);const d=await openDialog(p);assert.ok(d,'開かない');assert.ok(/検索|現在地/.test(d.text),'地点ページでない');});
spec('E-7','撮影地点の☆で登録ページ','full','#/explore',async p=>{await ready(p);await setObserver(p);await openFields(p);await p.locator('#skyMapObserverFav').click();await wait(p);const d=await openDialog(p);assert.ok(d&&/お気に入り|登録/.test(d.text),'登録ページが開かない');});
spec('E-8','確定で欄を閉じ、題名を地点→対象の要約にする','full','#/explore',async p=>{await both(p);await openFields(p);await p.locator('#mapWsConfirmConditions').click();await wait(p);assert.ok(!await fields(p),'閉じない');hasText(await text(p,'#mapWsTitle'),'菅生ケ丘','東京スカイツリー');});
spec('E-9','地図の中心に置く→撮影地点で、地図中央を撮影地点にして閉じる','full','#/explore',async p=>{await ready(p);await openFields(p);assert.ok(!(await sel(p)).observer);await p.locator('#mapWsPlacement').click();await wait(p,300);await p.locator('#mapWsPlaceObserver').click();await wait(p,800);assert.ok((await sel(p)).observer,'撮影地点にならない');assert.ok(!await fields(p),'欄が閉じない');});
spec('E-10','条件がそろう前のカードの「条件」で欄を開く','full','#/explore',async p=>{await ready(p);assert.equal((await text(p,'#mapWsCardView')).trim(),'条件');await p.locator('#mapWsCardView').click();await wait(p);assert.ok(await fields(p),'欄が開かない');});
spec('E-12','未ログインは案内とログインだけ','guest','#/explore',async p=>{await wait(p,800);hasText(await body(p),'探すを使うにはログインしてください');for(const s of ['#mapWsTitle','#exploreConditions','#mapWsCardView'])assert.ok(!await shown(p,s),s+' が出ている');});
spec('E-13','権限なしは利用不可の案内だけ','none','#/explore',async p=>{await wait(p,800);assert.ok(/利用が許可されていません/.test(await body(p)),'案内がない');for(const s of ['#mapWsTitle','#mapWsCardView'])assert.ok(!await shown(p,s),s+' が出ている');assert.ok(!/再試行/.test(await body(p)),'権限がないのに再試行を出す');hasText(await body(p),'探すの利用が許可されていません');});

// ---- 探す（撮影地点が中心の地図）
spec('W-1','右列・新しい地点・カード・情報欄・日時バーがある','full','#/explore',async p=>{await both(p);for(const s of ['.map-locate','#skyMapIn','#skyMapOut','.map-layers-btn','#mapWsNorth','#mapWsCenterToggle','#mapWsOrbitToggle','#mapWsNewPlaces','#mapWsCardView','#exploreDatesToggle','#wsBodyRise','#skyMapCalendarOpen','#skyMapTime'])assert.ok(await shown(p,s),s);});
spec('W-2','撮影地点がないとカードは案内と条件、中心切替は押せない','full','#/explore',async p=>{await ready(p);hasText(await text(p,'#mapWsCard'),'撮影地点を選んでください');assert.ok(await p.locator('#mapWsCenterToggle').isDisabled(),'中心切替が押せる');assert.ok(await shown(p,'#wsBodyRise'),'出入りがない');});
spec('W-3','地点と対象があるとカードは地点→対象と距離・方位','full','#/explore',async p=>{await both(p);const s=await text(p,'#mapWsCard');hasText(s,'菅生ケ丘','東京スカイツリー','km','方位');assert.equal((await text(p,'#mapWsCardView')).trim(),'見え方');});
spec('W-5','重なる日時と探索済みの期限','full','#/explore',async p=>{await both(p);await p.waitForFunction(()=>/まで探索済み/.test(document.body.innerText),null,{timeout:20000});});
spec('W-6','∨で重なる日時を畳み、地図の大きさを変えない','full','#/explore',async p=>{await both(p);const t=p.locator('#exploreDatesToggle'),before=await t.getAttribute('aria-expanded'),h=await p.evaluate(()=>document.querySelector('#exploreMapPanel')?.getBoundingClientRect().height||0);await t.click();await wait(p);assert.notEqual(await t.getAttribute('aria-expanded'),before,'状態が変わらない');const h2=await p.evaluate(()=>document.querySelector('#exploreMapPanel')?.getBoundingClientRect().height||0);assert.ok(Math.abs(h2-h)<=2,`地図の高さ ${h}→${h2}`);await t.click();await wait(p);assert.equal(await t.getAttribute('aria-expanded'),before);});
spec('W-7','さらに先の候補を探すで探索済みを延ばし、選択を保つ','full','#/explore',async p=>{await both(p);await p.waitForFunction(()=>/まで探索済み/.test(document.body.innerText),null,{timeout:20000});const a=await explored(p),s=await sel(p);await p.getByRole('button',{name:'さらに先の候補を探す'}).click();await p.waitForFunction(a=>{const m=/(\d{4})\/(\d{2})\/(\d{2})まで探索済み/.exec(document.body.innerText);return m&&m.slice(1).join('')>a;},a,{timeout:30000});assert.deepEqual(await sel(p),s,'選択が変わった');});
spec('W-9','情報欄の出を押すとその時刻へ移る','full','#/explore',async p=>{await ready(p);const m=/(\d{2}:\d{2})/.exec(await text(p,'#wsBodyRise'));await p.locator('#wsBodyRise').click();await wait(p);assert.equal(await p.locator('#skyMapTime').inputValue(),m[1]);});
spec('W-10','軌道は aria-pressed で出し入れする','full','#/explore',async p=>{await ready(p);const t=p.locator('#mapWsOrbitToggle'),a=await t.getAttribute('aria-pressed');assert.ok(a==='true'||a==='false','aria-pressed がない');await t.click();await wait(p,250);assert.notEqual(await t.getAttribute('aria-pressed'),a);});
spec('W-11','中心切替で対象中心へ移る','full','#/explore',async p=>{await both(p);await p.locator('#mapWsCenterToggle').click();await wait(p,800);hasText(await text(p,'#mapWsCard'),'中心に');});
spec('W-12','拡大・縮小・北を上は条件と日時を変えない','full','#/explore',async p=>{await both(p);const s=await sel(p),w=await when(p);for(const b of ['#skyMapIn','#skyMapOut','#mapWsNorth']){await p.locator(b).click();await wait(p,300);}assert.deepEqual(await sel(p),s);assert.equal(await when(p),w);});
spec('W-13','地図の種類を端末に保ち、月丼でも同じ種類','full','#/explore',async p=>{await ready(p);await p.locator('.map-layers-btn:visible').first().click();await wait(p,300);const opt=p.getByRole('menuitemradio',{name:/航空写真/}).or(p.getByRole('button',{name:/航空写真/})).or(p.getByRole('radio',{name:/航空写真/})).first();await opt.click();await wait(p,300);const v=await p.evaluate(()=>localStorage.getItem('sorami.mapLayer'));assert.ok(v&&v!=='std'&&v!=='standard',`保存されない ${v}`);await p.evaluate(()=>{location.hash='#/plane';});await wait(p,1500);await p.locator('.map-layers-btn:visible').first().click();await wait(p,300);const on=await p.evaluate(()=>[...document.querySelectorAll('[aria-checked=true],[aria-pressed=true],[aria-selected=true]')].filter(e=>e.getClientRects().length).map(e=>e.innerText).join('|'));assert.ok(/航空写真/.test(on),`月丼の選択 ${on}`);});
spec('W-14','共有で保存と共有のメニュー、外で閉じる','full','#/explore',async p=>{await both(p);await p.locator('#mapWsShare').click();await wait(p,300);assert.ok(await shown(p,'#mapWsMenu'),'開かない');await p.mouse.click(195,420);await wait(p,300);assert.ok(!await shown(p,'#mapWsMenu'),'外で閉じない');});
spec('W-15','☰（地図の左上）でアプリのメニュー','full','#/explore',async p=>{await ready(p);await p.locator('#mapWsMenuButton').click();await wait(p,300);assert.ok(await shown(p,'#toolsMenu'));});

// ---- 探す（対象が中心）
const toTarget=async p=>{await both(p);await p.locator('#mapWsCenterToggle').click();await wait(p,800);};
spec('T-1','対象中心のカードに天体と新しい地点・重なる日','full','#/explore',async p=>{await toTarget(p);const s=await text(p,'#mapWsCard');hasText(s,'東京スカイツリーを中心に（太陽）','中心が先端に来る線');assert.equal((await text(p,'#mapWsCardView')).trim(),'新しい地点を探す');assert.ok(await shown(p,'#mapWsCardSecond'),'重なる日がない');assert.ok(!await shown(p,'#mapWsNewPlaces'),'左下の新しい地点が残る');});
spec('T-3','記録の地点がなければ重なる日は押せない','full','#/explore',async p=>{await toTarget(p);assert.ok(await p.locator('#mapWsCardSecond').isDisabled(),'押せる');});
spec('T-3r','記録の地点があれば重なる日で記録の重なる日を開く','full','#/explore',async p=>{await toTarget(p);assert.ok(await p.locator('#mapWsCardSecond').isEnabled(),'押せない');await p.locator('#mapWsCardSecond').click();await wait(p,1000);const h=await p.evaluate(()=>location.hash);assert.ok(/records/.test(h),`開かない ${h}`);assert.equal(await p.locator('#notebookOpportunitiesTab').getAttribute('aria-selected'),'true','重なる日タブでない');},{storage:RECORDED});
spec('T-4','対象中心のカードの新しい地点を探すでGを開く','full','#/explore',async p=>{await toTarget(p);await p.locator('#mapWsCardView').click();await wait(p,600);hasText(await body(p),'撮影地点を探す');});
spec('T-5','中心を撮影地点へ戻すと重なる日時が戻る','full','#/explore',async p=>{await toTarget(p);assert.ok(!await shown(p,'#exploreDatesToggle'),'対象中心で重なる日時が出ている');await p.locator('#mapWsCenterToggle').click();await wait(p,800);assert.ok(await shown(p,'#exploreDatesToggle'),'戻らない');hasText(await text(p,'#mapWsCard'),'菅生ケ丘 → 東京スカイツリー');});

// ---- 新しい地点を探す
spec('G-1','撮影地点がないと条件欄を開く','full','#/explore',async p=>{await ready(p);await p.locator('#mapWsNewPlaces').click();await wait(p);assert.ok(await fields(p),'条件欄が開かない');});
spec('G-2','条件があると地図を見せたまま撮影地点を探すシートで探し始める','full','#/explore',async p=>{await both(p);await p.locator('#mapWsNewPlaces').click();await wait(p,300);const s=await body(p);hasText(s,'撮影地点を探す');assert.ok(/撮影候補を確認しています|候補/.test(s));assert.ok(await shown(p,'#skyMapView'),'地図が消えた');});
spec('G-5','キャンセルは探索を止めて続きを探すに変わり、閉じるで地図へ戻る','full','#/explore',async p=>{await both(p);await p.locator('#mapWsNewPlaces').click();await p.locator('#candidateSearchAction[data-candidate-started]').waitFor({timeout:10000});await wait(p,1500);
 // 前もって探した答えがある日はすぐ出る（2026-12-28）ので、探し直してから止める。答えの期間の外では、始まっている探索をそのまま止める。
 if((await text(p,'#candidateSearchAction')).trim()==='候補を探し直す'){await p.locator('#candidateSearchAction').click();await wait(p,500);}
 assert.equal((await text(p,'#candidateSearchAction')).trim(),'キャンセル');await p.locator('#candidateSearchAction').click();await wait(p,500);hasText(await body(p),'探索をキャンセルしました');assert.equal((await text(p,'#candidateSearchAction')).trim(),'続きを探す');await p.locator('#exploreBackToMap').click();await wait(p,2500);assert.ok(await shown(p,'#mapWsCardView'),'地図に戻らない');assert.ok(!/撮影候補を確認しています/.test(await body(p)),'遅れた探索が出る');});

// ---- 見え方
const toScene=async p=>{await both(p);await p.locator('#mapWsCardView').click();await wait(p,1500);};
spec('S-1','見え方に天体×対象、戻る、条件を編集','full','#/explore',async p=>{await toScene(p);const s=await body(p);hasText(s,'東京スカイツリー','戻る','条件を編集');});
spec('S-3','上のボタン（撮影設定・共有・記録・地図アプリ・位置を選ぶ）','full','#/explore',async p=>{await toScene(p);const l=await p.evaluate(()=>[...document.querySelectorAll('button,a')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(e=>e.getAttribute('aria-label')||e.innerText.trim()));for(const n of ['撮影設定','撮影計画を共有','記録に保存','撮影地点を地図アプリで開く','重ねる位置を選ぶ'])assert.ok(l.includes(n),n+' がない: '+l.join('|').slice(100,300));});
spec('S-4','地図で撮影位置を移動がある','full','#/explore',async p=>{await toScene(p);assert.ok(await p.getByText('地図で撮影位置を移動').count(),'ない');});
spec('S-5','戻るで地図へ、ルートと条件と日時を保つ','full','#/explore',async p=>{await both(p);const s=await sel(p),w=await when(p);await p.locator('#mapWsCardView').click();await wait(p,1500);await p.locator('#exploreBackToCandidates').click();await wait(p,800);assert.equal(await p.evaluate(()=>location.hash),'#/explore');assert.ok(await shown(p,'#mapWsCardView'),'地図に戻らない');assert.deepEqual(await sel(p),s);assert.equal(await when(p),w);});

// ---- 組み合わせ
spec('Z-21','対象だけ：対象中心で開き、中心切替と見え方は出ない','full','#/explore',async p=>{await ready(p);await setTarget(p,'skytree');hasText(await text(p,'#mapWsCard'),'東京スカイツリーを中心に');assert.ok(await p.locator('#mapWsCenterToggle').isDisabled(),'中心切替が押せる');assert.ok(!/見え方/.test(await text(p,'#mapWsCard')),'見え方が出る');});
spec('Z-22','地点だけ：見え方と重なる日時は出ない','full','#/explore',async p=>{await ready(p);await setObserver(p);assert.notEqual((await text(p,'#mapWsCardView')).trim(),'見え方');assert.ok(!await shown(p,'#exploreDatesToggle'),'重なる日時が出ている');assert.ok(await shown(p,'#wsBodyRise'));});
spec('Z-25','見え方では地図の右列を隠し、戻ると元のまま','full','#/explore',async p=>{await toScene(p);for(const s of ['#mapWsCenterToggle','#mapWsOrbitToggle','#mapWsNewPlaces'])assert.ok(!await shown(p,s),s+' が出ている');});
spec('Z-30','ロゴでホーム（全画面地図以外）','full','#/records',async p=>{await p.locator('#homeLink').click();await wait(p,600);assert.equal(await p.evaluate(()=>location.hash),'#/almanac');});
const ROUTES=[['Z-3','#/forecast/results',{guest:'結果を使うにはログインしてください',none:'結果の利用が許可されていません'}],['Z-4','#/explore',{guest:'探すを使うにはログインしてください',none:'利用が許可されていません'}],['Z-6','#/plane',{guest:'月丼を使うにはログインしてください',none:'月丼の利用が許可されていません'}],['Z-7','#/iss',{guest:'人工衛星を使うにはログインしてください',none:'人工衛星の利用が許可されていません'}],['Z-8','#/records',{guest:'記録を使うにはログインしてください',none:'記録の利用が許可されていません'}],['Z-9','#/admin',{guest:'ログインしてください',none:'権限がありません',full:'権限がありません'}]];
for(const [id,route,want] of ROUTES)for(const [u,w] of Object.entries(want))spec(id+u[0],`${route} を ${u} で開くと「${w}」`,u,route,async p=>{await wait(p,1000);hasText(await body(p),w);});
spec('Z-5f','#/aim/tower は両方の権限で #/explore へ移る','full','#/aim/tower',async p=>{await wait(p,800);assert.equal(await p.evaluate(()=>location.hash),'#/explore');});
spec('Z-10','未知のURLは予測を出し、URLはそのまま','full','#/bogus',async p=>{await wait(p,800);assert.ok(await shown(p,'#cards'),'予測が出ない');assert.equal(await p.evaluate(()=>location.hash),'#/bogus');});
spec('Z-1g','ホームは未ログインでも使える','guest','#/almanac',async p=>{assert.ok(await shown(p,'#almanacDashboard'));});

// ---- 月丼
spec('D-1','全画面の地図に運用・候補・ここから重ねる・右列・状態・日時バー','full','#/plane',async p=>{for(const s of ['#planePickHere','#planeIn','#planeOut','.map-layers-btn','#planeMapStatus','#planeDate','#planeTime','#planeScrubMode'])assert.ok(await shown(p,s),s);for(const n of [/運用/,/候補/])assert.ok(await p.getByRole('button',{name:n}).filter({visible:true}).count(),n+'');});
spec('D-2','風予報がなければ運用を推定できないと書く','full','#/plane',async p=>{hasText(await text(p,'#planeMapStatus'),'風予報がないため運用を推定できません');});
const opSheet=async p=>{await p.getByRole('button',{name:/運用/}).filter({visible:true}).first().click();await wait(p,400);};
spec('D-3','運用シートで空港と運用を手で選び、（手動）になる','full','#/plane',async p=>{await opSheet(p);assert.ok(await shown(p,'#planeAirportSearch'),'空港の検索がない');const v=await p.locator('#planeOp').evaluate(e=>[...e.options].map(o=>o.value));for(const k of ['dnfi1','dsfi1'])assert.ok(v.includes(k),`運用 ${v}`);await p.locator('#planeOp').selectOption('dnfi1');await wait(p,500);hasText(await body(p),'手動');});
spec('D-4','空港を選ぶと見出しへ反映、自動に戻すで羽田','full','#/plane',async p=>{await opSheet(p);await p.locator('#planeAirportSearch').fill('成田');await wait(p,400);await p.locator('#planeAirportResults button').first().click();await wait(p,500);hasText(await body(p),'成田');assert.ok(await shown(p,'#planeAirportAuto'),'自動に戻すがない');await p.locator('#planeAirportAuto').click();await wait(p,500);hasText(await body(p),'羽田');});
spec('D-6','手動の運用で状態の欄に重なる時刻か重ならないことを書く','full','#/plane',async p=>{await p.evaluate(()=>{AstroNotesTerrain.groundElevation=async()=>40;});await opSheet(p);await p.locator('#planeOp').selectOption('dnfi1');await wait(p,300);const c=p.locator('#planeSheetClose');if(await c.isVisible())await c.click();await p.locator('#planePickHere').click();await wait(p,1200);const s=await text(p,'#planeMapStatus');assert.ok(/重なる目安 \d{2}:\d{2}〜\d{2}:\d{2}|重なる時刻なし/.test(s),s.slice(0,120));assert.ok(/方位|高さ|°/.test(s),'月の方位・高さがない');});
spec('D-6e','標高が取れないと計算できないと書く','full','#/plane',async p=>{await p.evaluate(()=>{AstroNotesTerrain.groundElevation=async()=>{throw new Error('x');};});await opSheet(p);await p.locator('#planeOp').selectOption('dnfi1');await wait(p,300);const c=p.locator('#planeSheetClose');if(await c.isVisible())await c.click();await p.locator('#planePickHere').click();await wait(p,1200);hasText(await text(p,'#planeMapStatus'),'標高が不明のため計算できません');});
spec('D-8','候補で撮影地点の設定と観測候補','full','#/plane',async p=>{await p.getByRole('button',{name:/^候補$/}).filter({visible:true}).first().click();await wait(p,600);const s=await body(p);hasText(s,'撮影地点の設定');assert.ok(/観測候補/.test(s),'観測候補がない');});
spec('D-10n','権限なしは月丼の利用不可だけ','none','#/plane',async p=>{await wait(p,800);hasText(await body(p),'月丼の利用が許可されていません');assert.ok(!await shown(p,'#planePickHere'));});

// ---- 人工衛星
spec('I-1','衛星ボタン（ISS）、月が既定、候補、右列、秒までの日時','full','#/iss',async p=>{hasText(await text(p,'#issSatButton'),'ISS');assert.equal(await p.locator('#issMoon').getAttribute('aria-pressed'),'true');assert.equal(await p.locator('#issSun').getAttribute('aria-pressed'),'false');for(const s of ['#issSuggestionsOpen','#issIn','#issOut','.map-layers-btn','#issDate','#issTime'])assert.ok(await shown(p,s),s);assert.ok(/\d{2}:\d{2}:\d{2}/.test(await p.locator('#issTime').inputValue()),'秒がない');});
spec('I-2','衛星シートは一覧が取れなくても名前や番号で探せる','full','#/iss',async p=>{await p.locator('#issSatButton').click();await wait(p,800);const d=await openDialog(p);assert.ok(d,'開かない');hasText(d.text,'名前や番号で探すことはできます');});
spec('I-3','月と太陽はどちらか1つ、両方オフにもできる','full','#/iss',async p=>{await p.locator('#issSun').click();await wait(p,300);assert.equal(await p.locator('#issSun').getAttribute('aria-pressed'),'true');assert.equal(await p.locator('#issMoon').getAttribute('aria-pressed'),'false','両方が押されている');await p.locator('#issSun').click();await wait(p,300);assert.equal(await p.locator('#issSun').getAttribute('aria-pressed'),'false','オフにできない');assert.equal(await p.locator('#issMoon').getAttribute('aria-pressed'),'false');});
spec('I-4','候補で7日間の候補と探す範囲・この周辺を探すのシート','full','#/iss',async p=>{await p.locator('#issSuggestionsOpen').click();await wait(p,600);const d=await openDialog(p);assert.ok(d,'開かない');hasText(d.text,'これから7日の候補','地図の中心から探す範囲','この周辺を探す');});
spec('I-6','軌道要素が取れないと書き、画面は使える','full','#/iss',async p=>{hasText(await body(p),'軌道要素を取れませんでした');assert.ok(await p.locator('#issSatButton').isEnabled());});
spec('I-7n','権限なしは人工衛星の利用不可だけ','none','#/iss',async p=>{await wait(p,800);hasText(await body(p),'人工衛星の利用が許可されていません');assert.ok(!await shown(p,'#issSatButton'));});

// ---- 記録
spec('N-1','撮影地点タブに地図・編集・追加・入出力、空なら撮影機会を探す','full','#/records',async p=>{for(const s of ['#notebookPointsTab','#notebookTargetsTab','#notebookOpportunitiesTab','#notebookPlansTab','#notebookEdit','#recordTransferOpen'])assert.ok(await shown(p,s),s);assert.equal(await p.locator('#notebookPointsTab').getAttribute('aria-selected'),'true');const s=await body(p);hasText(s,'撮影地点はまだありません','撮影機会を探す');});
spec('N-2','地図で #/skymap へ','full','#/records',async p=>{await p.getByRole('button',{name:'地図で場所を探す'}).filter({visible:true}).first().click();await wait(p,800);assert.equal(await p.evaluate(()=>location.hash),'#/skymap');});
spec('N-3','0件では編集を押せない','full','#/records',async p=>{await p.locator('#notebookEdit').waitFor();assert.ok(await p.locator('#notebookEdit').isDisabled(),'0件で押せる');});
spec('N-3','記録があれば編集で選択モード、もう一度で戻る','full','#/records',async p=>{await p.locator('#notebookEdit').click();await wait(p,300);assert.ok(/選択中/.test(await body(p)),'選択モードにならない');await p.locator('#notebookEdit').click();await wait(p,300);assert.ok(!/選択中/.test(await body(p)),'戻らない');},{storage:RECORDED});
spec('N-4','追加で記録を追加するページ（保存・キャンセル）','full','#/records',async p=>{await p.getByRole('button',{name:'記録を追加'}).filter({visible:true}).first().click();await wait(p,500);const d=await openDialog(p);const s=d?d.text:await body(p);hasText(s,'保存','キャンセル');});
spec('N-5','…で入出力のページ（エクスポート・インポート）','full','#/records',async p=>{await p.locator('#recordTransferOpen').click();await wait(p,400);const d=await openDialog(p);assert.ok(d,'開かない');hasText(d.text,'撮影地点の入出力','エクスポート','インポート');});
spec('N-6','撮影機会を探すで #/explore へ','full','#/records',async p=>{await p.getByRole('button',{name:'撮影機会を探す'}).or(p.getByRole('link',{name:'撮影機会を探す'})).filter({visible:true}).first().click();await wait(p,800);assert.equal(await p.evaluate(()=>location.hash),'#/explore');});
spec('N-7','対象タブに対象を登録','full','#/records',async p=>{await p.locator('#notebookTargetsTab').click();await wait(p,400);hasText(await body(p),'対象を登録');});
spec('N-8','重なる日タブを開ける','full','#/records',async p=>{await p.locator('#notebookOpportunitiesTab').click();await wait(p,400);assert.equal(await p.locator('#notebookOpportunitiesTab').getAttribute('aria-selected'),'true');});
spec('N-9','予定タブを開ける','full','#/records',async p=>{await p.locator('#notebookPlansTab').click();await wait(p,400);assert.equal(await p.locator('#notebookPlansTab').getAttribute('aria-selected'),'true');});
spec('N-11n','権限なしは記録の利用不可だけ','none','#/records',async p=>{await wait(p,800);hasText(await body(p),'記録の利用が許可されていません');assert.ok(!await shown(p,'#notebookTabs'));});

(async()=>{
 const b=await (engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{headless:true}:{channel:'chrome',headless:true}),res=[];
 for(const it of items){
  if(only.size&&!only.has(it.id))continue;
  const u=USERS[it.user],tools=u?.tools||null;
  const c=await b.newContext({viewport:{width:390,height:844},colorScheme:'dark',locale:'ja-JP',timezoneId:'Asia/Tokyo',permissions:[]});
  if(it.opts.clock)await c.clock.setFixedTime(new Date(it.opts.clock));
  if(u)await c.addInitScript(({u})=>{sessionStorage.setItem('sorami.token',JSON.stringify({token:'synthetic-spec',loginId:'spec',role:u.role,tools:u.tools}));},{u});
  await c.addInitScript(()=>{window.open=()=>null;});
  if(it.opts.storage)await c.addInitScript(s=>{for(const [k,v] of Object.entries(s))localStorage.setItem(k,v);},it.opts.storage);
  await c.route('**/*',async r=>{const url=new URL(r.request().url());
   if(url.origin===new URL(base).origin)return r.continue();
   if(/zekkei-api|localhost:8787/.test(url.href)){const P=url.pathname;
    if(P.startsWith('/prediction'))return r.fulfill({status:503,headers,json:{error:'x'}});
    if(!u)return r.fulfill({status:401,headers,json:{error:'ログインしてください'}});
    const tm=/^\/tools\/([a-z]+)\/access$/.exec(P);if(tm&&!tools.includes(tm[1]))return r.fulfill({status:403,headers,json:{error:DENY[tm[1]]||'この機能の利用が許可されていません'}});
    if(P.startsWith('/admin'))return r.fulfill({status:403,headers,json:{error:'権限がありません'}});
    return r.fulfill({status:200,headers,json:{allowed:true,tool:tm?.[1]||'skymap',loginId:'spec',role:u.role,tools,credentials:[],hasPassword:true,recoveryCodes:10,favorites:[],sightings:[],records:[],rev:1,more:false}});}
   return r.abort();});
  const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.dismiss().catch(()=>{}));let outcome;
  try{await p.goto(base+'index.html'+it.route);await p.waitForFunction(()=>{try{return typeof PAGE_DIALOGS==='object';}catch{return false;}},null,{timeout:15000});await p.waitForTimeout(1400);await it.fn(p);assert.deepEqual(errors,[],'画面のエラー');outcome={id:it.id,status:'PASS'};}
  catch(e){outcome={id:it.id,status:'FAIL',why:e.message.split('\n')[0].slice(0,200)};}
  res.push({...outcome,name:it.name});console.log(outcome.status,it.id,it.name,outcome.why||'');
  await c.close();
 }
 await b.close();
 if(process.env.SPEC_OUT)fs.writeFileSync(process.env.SPEC_OUT,JSON.stringify(res,null,1));
 const n=s=>res.filter(x=>x.status===s).length;console.log(`${n('FAIL')?'FAIL':'PASS'} map spec items pass=${n('PASS')} fail=${n('FAIL')}`);
 process.exit(n('FAIL')?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
