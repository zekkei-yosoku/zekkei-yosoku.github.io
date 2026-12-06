const style = document.createElement('style');
style.textContent = `
#myRecordsHub .notebook-edit-head{flex-wrap:nowrap;min-height:44px;margin-bottom:12px}#notebookCount{font-size:15px;min-width:0;overflow-wrap:anywhere}#myRecordsHub .notebook-edit-head #notebookEdit{margin-left:auto;min-height:44px;flex:none}\
#myRecordsHub .notebook-edit-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:12px}#myRecordsHub .notebook-edit-filters select{width:100%;min-height:44px}\
#myRecordsHub .notebook-select-tools{display:flex;justify-content:space-between;gap:12px;align-items:center;border-bottom:1px solid var(--line);min-height:48px}\
#myRecordsHub .notebook-select-tools button{display:inline-flex;align-items:center;gap:12px;min-height:44px;padding:0;background:transparent}#myRecordsHub .notebook-select-tools #notebookSelectNone{font-size:13px;color:var(--accent)}\
#myRecordsHub .notebook-check{display:block;flex:none;color:var(--secondary)}#myRecordsHub [aria-checked=true]>.notebook-check,#myRecordsHub [aria-checked=mixed]>.notebook-check{color:var(--accent)}\
#myRecordsHub [data-notebook-place][role=checkbox]{display:grid;grid-template-columns:24px minmax(0,1fr);column-gap:12px;align-items:center;padding:14px 0;min-height:72px;scroll-margin-block:12px 110px}#myRecordsHub [data-notebook-place][role=checkbox]>.notebook-check{grid-column:1;grid-row:1/3}\
#myRecordsHub [data-notebook-place][role=checkbox]>strong,#myRecordsHub [data-notebook-place][role=checkbox]>.sub-line{grid-column:2;min-width:0}\
#myRecordsHub .notebook-bulk{position:sticky;bottom:0;z-index:2;display:flex;gap:12px;align-items:center;padding:12px 0 max(12px,env(safe-area-inset-bottom));margin:0;background:var(--card);border-top:1px solid var(--line)}#myRecordsHub .notebook-bulk button{flex:1;min-width:0;min-height:44px}\
@media(max-width:360px){#myRecordsHub .notebook-edit-filters{grid-template-columns:1fr}}

.alignment-heading{font-size:14px;color:var(--secondary);margin:8px 0 12px}.alignment-controls>.fav-in{display:block;width:100%;margin:10px 0}.alignment-controls .aim-limb button,#aimAlignmentDetails .aim-limb button{min-height:58px;flex-direction:row;justify-content:center;gap:6px;font-size:13px}\
@media(max-width:360px){.alignment-controls .aim-limb button,#aimAlignmentDetails .aim-limb button{font-size:12px;gap:3px}.alignment-controls .aim-limb svg,#aimAlignmentDetails .aim-limb svg{width:23px;height:23px}}.shooting-location-actions{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 14px}\
.shooting-location-actions .sky-map-link{margin:0}.shooting-alignment{display:flex;gap:8px;flex-wrap:wrap}.shooting-alignment select{min-width:0;flex:1;min-height:44px;font-size:16px}.shooting-overlap{padding:8px;border-radius:8px}\
.shooting-overlap-on{background:var(--accent);color:var(--on-accent,#fff);font-weight:bold}#aimView .preview-workspace{display:block}#aimView .preview-tabs{display:none}
/* Shooting-point details scroll only vertically, including native iOS date fields. */
#myShapeSheet [data-shape-mode][aria-pressed=true]{background:var(--accent);color:var(--bg);font-weight:700}#myShapeSheet{overflow:hidden;min-width:0}#myShapeSheet .sheet-body{overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}\
#myShapeSheet .my-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}#myShapeSheet canvas{display:block;width:100%;height:320px;touch-action:none}#myShapeSheet .mapwrap{position:relative;overflow:hidden;border-radius:12px}#myShapeSheet select{flex:1;min-width:100px;width:0}\
#myShapeSheet button{min-height:44px}#myShapeSheet .shape-fixed-pin{position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);pointer-events:none;filter:drop-shadow(0 1px 2px #0008)}#myShapeSheet .shape-fixed-pin[hidden]{display:none}#myShapeSheet .shape-options{margin:12px 0}\
#myShapeSheet .shape-options summary,#shapeSavedMenu>summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-size:13px;color:var(--accent)}#shapeSavedMenu{margin-top:6px}\
#myShapeSheet #shapeSavedMenu>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--sunk);color:var(--text);font-size:13px;font-weight:700;list-style:none}\
#shapeSavedMenu>summary::-webkit-details-marker{display:none}#shapeSavedMenu>summary>span{min-width:0;white-space:nowrap}#shapeSavedMenu>summary>svg{flex:none}#shapeSavedMenu[open]>summary>svg{transform:rotate(180deg)}#myShapeSheet #shapeSavedMenu>.my-actions{margin-top:8px}\
#myShapeSheet .shape-options .my-actions{margin-top:6px}#myShapeSheet #shapeHelp{margin:8px 0}#myShapeSheet #shapeApply{margin-top:8px}#myShapeSheet #shapeVertexTools[hidden]{display:none}\
#shapeLocationPanel [data-shape-source][aria-pressed=true]{background:var(--accent);color:var(--on-accent,#142332)}#myShapeSheet .mapzoom{position:absolute;right:8px;top:auto;bottom:8px;display:flex;flex-direction:column;gap:5px}\
#myShapeSheet .mapzoom button{width:44px;background:var(--card);color:var(--text)}#shapeSavedLocations .chip{max-width:100%;white-space:normal;overflow-wrap:anywhere}#shapeLocationPanel .my-actions input{flex:1;min-width:0;width:0;font-size:16px}#myShapeSheet #shapeApply{width:100%}\
#myNewPlaceNameLabel{display:block;min-width:0;grid-column:2}#myNewPlaceName{width:100%;font-size:16px}#myNewPlaceNameLabel[hidden],#myPlaceName[hidden]{display:none}
#myPlaceSheet{overflow:hidden;min-width:0}
#myPlaceSheet[open]{display:flex;flex-direction:column}
#myPlaceSheet .sheet-head{flex:none;min-width:0}
#myPlaceSheet .sheet-head strong{min-width:0;overflow-wrap:anywhere}
#myPlaceSheet .sheet-body{min-width:0;min-height:0;max-width:100%;overflow-x:hidden;overflow-y:auto;touch-action:pan-y;overscroll-behavior:contain}
#myPlaceSheet .my-form,#myPlaceSheet .fav-in{min-width:0;max-width:100%}
#myPlaceSheet input[type=date]{-webkit-appearance:none;appearance:none;display:block;min-height:44px}
#myPlaceSheet input[type=date]::-webkit-date-and-time-value{text-align:left}
#myPlaceSheet .my-actions{display:flex;flex-wrap:wrap;gap:6px}
.my-secondary{margin-top:12px;border-top:1px solid var(--line);padding-top:8px}.my-secondary>summary{min-height:36px;cursor:pointer;font-size:.81rem;color:var(--secondary)}
.my-places{margin:10px 0 4px;padding-top:8px;border-top:1px solid var(--line)}
.my-head{display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap;margin:4px 0}
.my-status{margin:0;flex:1 1 180px}
#myRecordsHub .my-head .my-add-point{margin-left:auto;display:inline-flex;align-items:center;justify-content:center;flex:none;width:44px;min-width:44px;min-height:44px;padding:0;cursor:pointer}
.my-title{font-size:.95rem;margin:10px 0 4px}
.my-title .tiny{margin-left:4px;font-weight:normal}
.my-list .my-place-row{display:block;width:100%;text-align:left}
.my-mark{display:inline-block;min-width:1.4em}
.my-mark.seen{color:#2f9e5b}.my-mark.partial{color:#c07a00}.my-mark.hidden{color:var(--tertiary)}
.my-result{display:flex;gap:6px;margin:4px 0 8px}
.my-result button{flex:1 1 0;min-height:44px}
.my-result button[aria-pressed="true"]{background:var(--accent);color:var(--on-accent,#fff)}
.my-form{margin-top:14px}
#myPlaceSheet .condition-label{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:var(--muted);line-height:22px;margin-bottom:6px}
#myPlaceSheet .my-input-field{display:grid;grid-template-columns:22px minmax(0,1fr);gap:10px;align-items:center}
#myPlaceSheet .my-input-field > .condition-label{margin:0}
#myPlaceSheet .my-input-field > .condition-label > span{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#myPlaceSheet #myRecordTarget:has(option:checked[value=""]){color:var(--tertiary)}
#myPlaceSheet #myRecordTarget option{color:var(--text)}
#myPlaceSheet .my-location-value{padding:14px 12px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--text);font-size:16px;overflow-wrap:anywhere;text-align:left;min-height:52px;width:100%;cursor:pointer}\
#myPlaceSheet #myRecordSave:disabled{opacity:.45;cursor:default}#myPlaceSheet .my-location-value.is-empty{color:var(--tertiary)}#myPlaceSheet .my-input-field{margin:12px 0}#myPlaceSheet .my-location-value:disabled{color:var(--tertiary);cursor:default}
#myPlaceSheet .my-record-editor{padding:14px 0;border-block:1px solid var(--line);margin:12px 0}#myPlaceSheet .my-record-editor[hidden]{display:none}#myPlaceSheet .my-target-record{padding:12px 0;border-bottom:1px solid var(--line)}\
#myPlaceSheet .my-target-record>summary{cursor:pointer;min-height:44px;padding:4px 0;list-style:none}#myPlaceSheet .my-target-record>summary::after{content:"記録を見る ▾";font-size:12px;color:var(--secondary)}#myPlaceSheet .my-target-record[open]>summary::after{content:"記録を閉じる ▴"}\
#myPlaceSheet .my-target-record .my-record{flex:1;min-width:0;overflow-wrap:anywhere}
#myPlaceSheet #myRecordTarget{min-height:52px;border-radius:12px;font-size:16px;margin:0}
.my-body-options{border:0;padding:0;margin:14px 0 8px;min-width:0}
#myPlaceBodies{display:flex;gap:6px;flex-wrap:wrap}
#myPlaceBodies label{display:flex;align-items:center;gap:6px;min-height:44px;padding:0 10px;border:1px solid var(--line);border-radius:10px;font-size:14px}
#myPlaceBodies label:has(:checked){border-color:var(--accent);background:var(--sunk)}
#myPlaceBodies input{accent-color:var(--accent);width:16px;height:16px;margin:0}
.my-form .fav-btn{margin-top:10px;width:100%}
.my-actions{margin:6px 0}
#myPlaceSheet .my-draft-target{align-items:center;gap:12px;padding:10px 0}#myPlaceSheet .my-draft-target .my-record{flex:1;min-width:0;overflow-wrap:anywhere}#myPlaceSheet .my-draft-target button{flex:none;min-width:60px;min-height:44px}
#myRecordsHub .my-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}#myRecordsHub .my-actions select{flex:1 1 130px;width:0;min-width:0}
.my-record{cursor:default}
.my-picker{margin-bottom:8px}
`;
style.textContent+=`
#recordOpportunities{max-width:780px;margin-inline:auto}
.record-opportunity-controls{display:grid;gap:12px}
.record-opportunity-period{display:grid;grid-template-columns:minmax(0,1fr) 64px;gap:4px;align-items:center}
.record-opportunity-period[hidden]{display:none}.record-opportunity-period button{min-width:0;min-height:44px;padding:4px;font-size:14px}
.record-opportunity-period:has(#recordOpportunityToday[hidden]){grid-template-columns:minmax(0,1fr)}#recordOpportunityToday[hidden]{display:none}
.record-opportunity-date{position:relative;display:grid;place-items:center;min-width:0;height:44px;font-size:16px;font-weight:600;white-space:nowrap;border:1px solid var(--line);border-radius:10px;background:var(--card)}
.record-opportunity-date input{position:absolute;inset:0;width:100%;height:44px;min-width:0;margin:0;opacity:0;font-size:16px;cursor:pointer}
.record-opportunity-date:focus-within{outline:2px solid var(--accent);outline-offset:2px}
.record-opportunity-filters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.record-opportunity-filter{display:grid;gap:4px;min-width:0;font-size:12px;color:var(--secondary)}
.record-opportunity-filters .record-opportunity-select{box-sizing:border-box;width:100%;min-width:0;min-height:44px;font-size:16px;margin:0;background-color:var(--card)}
.record-opportunity-scope{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0}
.record-opportunity-scope[hidden]{display:none}#recordsView[data-place-list] #notebookTabs{display:none}#recordOpportunities :is([data-candidate-address],[data-place-kind]){display:none}
#recordOpportunityScopeName{min-width:0;overflow-wrap:anywhere;font-size:17px;font-weight:700}
.record-opportunity-scope .chip{min-height:44px;padding:4px 12px;font-size:14px;white-space:nowrap}
@media(max-width:360px){
 .record-opportunity-scope{grid-template-columns:1fr auto;grid-template-areas:'back all' 'name name';gap:4px 8px}
 #recordOpportunityScopeBack{grid-area:back;justify-self:start}#recordOpportunityScopeClear{grid-area:all}#recordOpportunityScopeName{grid-area:name}
}
.record-opportunity-select{text-align:left;position:relative;padding:10px 30px 10px 12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);border:1px solid var(--line);border-radius:10px}
.record-opportunity-select::after{content:'';position:absolute;right:13px;top:17px;width:7px;height:7px;border-right:2px solid var(--secondary);border-bottom:2px solid var(--secondary);transform:rotate(45deg)}
.record-opportunity-select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.record-opportunity-picker{box-sizing:border-box;width:min(440px,calc(100vw - 28px));max-height:min(80dvh,640px);padding:16px;border:1px solid var(--line);border-radius:18px;background:var(--card);color:var(--text);overflow:hidden}
.record-opportunity-picker[open]{display:flex;flex-direction:column;gap:12px}
.record-opportunity-picker::backdrop{background:rgba(0,0,0,.6)}
.record-opportunity-picker-head,.record-opportunity-picker-tools,.record-opportunity-picker-foot{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-shrink:0}
.record-opportunity-picker h2{font-size:18px;margin:0}.record-opportunity-picker button{min-height:44px;font-size:14px}
.record-opportunity-picker #recordOpportunityPickerSearch{box-sizing:border-box;width:100%;min-height:44px;font-size:16px;margin:0;flex-shrink:0}
.record-opportunity-picker-tools{justify-content:flex-start}.record-opportunity-picker-tools button{flex:1}
.record-opportunity-picker-list{overflow:auto;overscroll-behavior:contain;min-height:0;scroll-padding:6px}
.record-opportunity-picker-item{display:flex;align-items:center;gap:12px;min-height:48px;padding:8px 4px;box-sizing:border-box;border-bottom:1px solid var(--line);overflow-wrap:anywhere;cursor:pointer}
.record-opportunity-picker-item input{width:20px;height:20px;margin:0;flex-shrink:0;accent-color:var(--accent)}
.record-opportunity-picker-foot #recordOpportunityPickerApply{min-width:96px;background:var(--accent);color:var(--accent-ink,var(--bg))}
:is(#recordOpportunityStatus,#recordOpportunityNotice){margin:12px 0;color:var(--secondary)}:is(#recordOpportunityStatus,#recordOpportunityNotice):empty{display:none}
#recordOpportunityList:not(:empty){margin-top:12px;border-top:1px solid var(--line)}
.record-opportunity-day{margin:0;padding:10px 0 0;font-size:14px;color:var(--secondary)}#recordOpportunityList .record-opportunity-row{padding:8px 0!important;row-gap:2px!important;min-height:0!important}#recordOpportunityList [data-candidate-meta]{align-items:center}
.record-opportunity-through{margin:10px 0 0;color:var(--secondary)}
.record-opportunity-through:empty{display:none}
#recordOpportunityMore{min-height:44px}
.record-progress-count{margin-inline-start:6px;color:var(--secondary);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.record-opportunity-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 0}.record-opportunity-actions:has(>button:not([hidden])){padding-bottom:4px}
.record-opportunity-row:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.record-opportunity-moon-time{display:inline-flex;align-items:center;justify-content:flex-end}
`;
style.textContent+=`
#myRecordHeight{min-width:0;border:0;border-block:1px solid var(--line);padding:14px 0;margin:14px 0}
#myRecordHeight legend{float:left;width:100%;padding:0;margin:0 0 12px;font-size:14px;font-weight:600}
#myRecordHeight legend+label{clear:both}
.record-height-label{display:block;font-size:12px;color:var(--secondary);margin:10px 0 6px}
.record-height-ground{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}
.record-height-number{display:flex;align-items:center;gap:8px;min-width:0;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--card)}
#myRecordHeight input{box-sizing:border-box;min-width:0;width:100%;min-height:44px;margin:0;padding:8px 0;border:0;background:transparent;font-size:16px;color:var(--text)}
.record-height-number>span{font-size:13px;color:var(--secondary)}
.record-height-modes,.record-height-values{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;min-width:0}
.record-height-modes{padding:3px;background:var(--sunk);border-radius:10px;margin-bottom:8px}
#myRecordHeight button{min-height:44px;font-size:14px}
.record-height-modes button{border:0;border-radius:8px;background:transparent;color:var(--secondary)}
.record-height-modes button[aria-pressed=true]{background:var(--card);color:var(--accent);box-shadow:0 1px 4px #0002}
.record-height-values>label{min-width:0}.record-height-values .tiny{display:block;margin:0 0 4px}
#myHeightFixedFields{grid-template-columns:minmax(0,1fr);padding-top:20px}
#myHeightFixedFields[hidden],#myHeightRangeFields[hidden],#myRecordHeight[hidden]{display:none!important}
#myRecordHeight .warn{font-size:12px;margin:8px 0 0}
`;
style.textContent+=`
.record-alignment-editor{flex-basis:100%;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:6px 0 2px;min-width:0}
#myPlaceSheet .my-draft-target:has(.record-alignment-editor){flex-wrap:wrap}
.record-alignment-position{display:grid;gap:4px;min-width:0;font-size:12px;color:var(--secondary)}
.record-alignment-position select{box-sizing:border-box;width:100%;min-width:0;min-height:44px;margin:0;font-size:16px}
.record-alignment-legacy{margin:0}
#skyMapAlignmentControls{display:grid;gap:8px}
#previewEyeHeightControls{margin:0 0 6px;padding:0;border:0;background:none;min-width:0}
#previewEyeHeightControls[hidden]{display:none!important}
.preview-eye-row{display:grid;grid-template-columns:minmax(0,1fr) 96px;column-gap:10px;align-items:end}
.preview-eye-tools{min-width:0}.preview-eye-scale{display:block;font-size:11px;line-height:14px;color:var(--secondary);margin:0}
.preview-eye-value,#aimLook .preview-focal-bar .preview-focal-value{display:flex;align-items:center;justify-content:flex-end;gap:2px;height:44px;min-width:0;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
#previewEyeValue,#aimLook .preview-focal-value [data-preview-focal-input]{box-sizing:border-box;width:0;flex:1;min-width:0;min-height:44px;padding:0;border:0;background:transparent;color:var(--text);text-align:right;font-size:15px;font-weight:600;appearance:textfield;border-radius:0}
.preview-eye-value,#aimLook .preview-focal-bar .preview-focal-value{box-sizing:border-box;border:1px solid var(--line);border-radius:8px;background:var(--sunk);padding:0 6px;cursor:text}
.preview-eye-value:focus-within,#aimLook .preview-focal-bar .preview-focal-value:focus-within{border-color:var(--accent);outline:2px solid color-mix(in srgb,var(--accent) 28%,transparent);outline-offset:1px}
#previewEyeValue::-webkit-inner-spin-button,#previewEyeValue::-webkit-outer-spin-button{appearance:none;margin:0}
.numeric-ruler-track{box-sizing:border-box;position:relative;min-width:0;height:46px;overflow:hidden;border:1px solid var(--line);border-radius:8px;background:var(--sunk)}
.numeric-ruler-track .numeric-ruler{height:44px;width:100%;cursor:ew-resize;direction:ltr}
.numeric-ruler-track .sky-map-timeline-center{top:4px;bottom:4px}.numeric-ruler-track .sky-timeline-label{top:20px}
#previewEyeRuler .sky-timeline-tape{background-image:repeating-linear-gradient(to right,var(--line) 0 1px,transparent 1px calc(var(--timeline-unit)*5));background-size:calc(var(--timeline-unit)*5) 8px!important}
#aimLook .preview-focal-tools{margin:0}
#aimLook .aim-lens .preview-focal-bar{grid-template-columns:minmax(0,1fr) 96px;margin:0;column-gap:10px}
#aimLook .preview-focal-scale{font-size:11px;line-height:14px}
.preview-focal-tools .numeric-ruler-track{width:100%;height:46px}
[data-focal-range][hidden]{display:none!important}
#aimLook .preview-focal-bar .preview-focal-value{box-sizing:border-box;width:96px;min-width:96px;max-width:96px;height:44px;line-height:normal;padding-bottom:0;font-variant-numeric:tabular-nums}
#previewEyeError{margin:4px 0 0;color:var(--secondary)}
`;
style.textContent+=`
/* 2026-11-10 ユーザー「ボタン逆の方がいい」「+を追加に」「…も他と同じように楕円で」: 地図・編集・追加の楕円、右端に…の楕円 */
#myRecordsHub .my-head .my-add-point{margin-left:0;width:auto;min-width:44px;min-height:34px;padding:0 12px}
#myRecordsHub .my-head .record-transfer-more{display:inline-flex;align-items:center;justify-content:center;margin-left:auto;width:auto;min-width:44px;min-height:34px;padding:0 12px;flex:none}
.record-transfer-sheet{box-sizing:border-box;width:min(560px,calc(100vw - 24px));max-height:85dvh;border:1px solid var(--line);border-radius:16px;background:var(--card);color:var(--text);padding:0;overflow:auto}
.record-transfer-sheet::backdrop{background:#0009}.record-transfer-sheet .sheet-head{position:sticky;top:0;z-index:1;background:var(--card);padding:12px 16px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line)}
.record-transfer-sheet .sheet-head button{min-height:44px}.record-transfer-sheet .sheet-body{padding:12px 16px 16px;min-width:0}
.record-transfer-sheet .transfer-menu-action{width:100%;min-height:52px;text-align:left;display:block;font-size:16px}
.record-transfer-sheet .fav-btn{width:100%;min-height:44px;margin-top:12px}.record-transfer-sheet .transfer-select-tools{display:flex;gap:8px}.record-transfer-sheet .transfer-select-tools button{min-height:44px}
.transfer-place-list{max-height:38dvh;overflow:auto;overscroll-behavior:contain;margin-top:8px}.transfer-place{display:flex;align-items:center;gap:12px;min-height:48px;padding:8px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}\
.transfer-place input{width:20px;height:20px;margin:0;flex:none;accent-color:var(--accent)}
.transfer-preview-place{display:grid;gap:4px;padding:12px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}#myRecordBodies{margin:12px 0}#myRecordBodies>summary{min-height:44px;display:list-item;align-content:center;color:var(--text);font-size:14px}
`;
style.textContent+=`
#myRecordsHub .my-actions select.record-sort-select,.record-sort-row select.record-sort-select{flex:0 0 auto;width:auto;min-width:96px;min-height:44px}
.record-sort-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}.record-sort-row input[type=search]{flex:1 1 160px;width:0;min-width:0}.record-sort-slot{display:contents}
.record-sort-locate{min-height:44px}.record-sort-status{flex:1 0 100%;margin:0}
`;
document.head.append(style);

