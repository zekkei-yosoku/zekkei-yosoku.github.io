import {$,esc} from '../../ui/presentation-helpers.js';
import {copyText} from '../places/map-apps.js';
import {accountFail,apiTransport,auth,withPendingAction} from './session-and-access.js';
// つないだAIの一覧と解除（2026-12-30）。許可する画面は connect.html。詳細を開いたときだけ取得し、別利用者や閉じた画面へ書き戻さない。
let aiListRequest = 0;
async function loadConnectedAi() {
  const panel = $("accountSheet"), token = auth?.token, own = ++aiListRequest;
  const current = () => own === aiListRequest && panel.open && auth?.token === token && panel.dataset.accountView === 'ai';
  $("accountErr").hidden = true;
  $("accountAiRetry").hidden = true;
  $("accountAiNew").hidden = $("accountAiPaused").hidden = true;
  $("accountAiList").textContent = '確認しています…';
  try {
    const { grants, available } = await apiTransport("GET", "/ai/grants");
    if (!current()) return;
    // 停止中は新しくつなげない。つなぎ方の代わりに、止まっていることを出す
    $("accountAiNew").hidden = !available;
    $("accountAiPaused").hidden = available;
    const when = (t) => new Date(t).toLocaleDateString("ja-JP");
    $("accountAiList").innerHTML = grants.length ? grants.map((g) => `<div class="fav-row">
          <div class="list-item" style="border-top:none">${esc(g.name)}${g.local ? '<span class="tiny"> ・ 端末のアプリ</span>' : ""}
            <div class="tiny">読める範囲：${g.personal ? "撮影候補と自分の情報" : "撮影候補だけ"}<br>つないだ日 ${when(g.createdAt)}<br>最終利用 ${when(g.lastUsedAt)}</div></div>
          <button class="chip" data-ai-revoke="${esc(g.id)}" aria-label="${esc(g.name)}（${when(g.createdAt)}）を解除" style="align-self:center;color:var(--red)">解除</button>
        </div>`).join("") : `<p class="tiny account-empty">つないだAIはありません。</p>`;
    for (const el of $("accountAiList").querySelectorAll("[data-ai-revoke]")) el.onclick = withPendingAction(panel, el, async () => {
      if (!confirm("このAIの接続を解除します。\nこれから先は読めなくなります。すでに渡した情報は取り消せません。\n\n解除しますか？")) return;
      $("accountErr").hidden = true;
      try { await apiTransport("POST", "/ai/grants/revoke", { id: el.dataset.aiRevoke }); if (current()) await loadConnectedAi(); }
      catch (e) { accountFail(e.message); }
    });
  } catch (e) {
    if (!current()) return;
    $("accountAiList").textContent = 'つないだAIを確認できませんでした。';
    $("accountAiRetry").hidden = false;
    accountFail(e.message);
  }
}
$("accountAiRetry").onclick = loadConnectedAi;
$("accountAiCopy").onclick = async () => {
  const button = $("accountAiCopy"), copied = await copyText($("accountAiUrl").textContent);
  button.textContent = copied ? "コピーしました" : "コピーできませんでした";
  setTimeout(() => { button.textContent = "URLをコピー"; }, 2000);
};
export {loadConnectedAi};
