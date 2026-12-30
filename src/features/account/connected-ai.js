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
    const { grants, available, muse } = await apiTransport("GET", "/ai/grants");
    if (!current()) return;
    // 停止中は新しくつなげない。つなぎ方の代わりに、止まっていることを出す
    $("accountAiNew").hidden = !available;
    $("accountAiPaused").hidden = available;
    showMuseId(muse);
    const when = (t) => new Date(t).toLocaleDateString("ja-JP");
    $("accountAiList").innerHTML = grants.length ? grants.map((g) => `<div class="fav-row">
          <div class="list-item" style="border-top:none">${esc(g.name)}${g.local ? '<span class="tiny"> ・ 端末のアプリ</span>' : ""}
            <div class="tiny">読める範囲：${g.personal ? "撮影候補と自分の情報" : "撮影候補だけ"}<br>追加：${g.add ? "予定とお気に入りを足せる" : "できない"}<br>つないだ日 ${when(g.createdAt)}<br>最終利用 ${when(g.lastUsedAt)}</div></div>
          <button class="chip" data-ai-revoke="${esc(g.id)}" aria-label="${esc(g.name)}（${when(g.createdAt)}）を解除" style="align-self:center;color:var(--red)">解除</button>
        </div>`).join("") : `<p class="tiny account-empty">つないだAIはありません。</p>`;
    for (const el of $("accountAiList").querySelectorAll("[data-ai-revoke]")) el.onclick = withPendingAction(panel, el, async () => {
      if (!confirm("このAIの接続を解除します。\nこれから先は、読むことも追加もできなくなります。すでに渡した情報は取り消せません。\n\n解除しますか？")) return;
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
// 自分専用のID。発行した本人のアカウントでだけ許可できる
function showMuseId(id) {
  $("accountAiMuseId").textContent = id || "";
  $("accountAiMuseIssue").hidden = id !== null;   // 前の版のAPIは返さない。その時は発行も出さない
  $("accountAiMuseId").hidden = $("accountAiMuseCopy").hidden = $("accountAiMuseRenew").hidden = !id;
}
const issueMuseId = (button, replace) => withPendingAction($("accountSheet"), button, async () => {
  if (replace && !confirm("Muse用のIDを作り直します。\n今つないでいるMuseは切れます。新しいIDで、つなぎ直してください。\n\n作り直しますか？")) return;
  const token = auth?.token;
  $("accountErr").hidden = true;
  try {
    await apiTransport("POST", "/ai/clients/issue", { kind: "muse", replace });
    if (auth?.token === token) await loadConnectedAi();
  } catch (e) { if (auth?.token === token) accountFail(e.message); }
});
$("accountAiMuseIssue").onclick = issueMuseId($("accountAiMuseIssue"), false);
$("accountAiMuseRenew").onclick = issueMuseId($("accountAiMuseRenew"), true);
$("accountAiRetry").onclick = loadConnectedAi;
// Museのチャットへ貼る頼み文。IDは入れない（Museでは本人が接続の画面で入れる。会話にも残さない）
const museRequest = () => `AstroNotesをカスタムコネクタとして追加してください。
URL：${$("accountAiUrl").textContent}
認証：OAuth（PKCE S256）。クライアントシークレットは無し（token endpoint の認証方式は none）
scope：candidates:read
クライアントIDは、私が接続の画面で入力します。準備ができたら「連携する」のカードを出してください。ログインと許可は私がします。`;
const codeRequest = () => `AstroNotesをMCPサーバーとして追加してください。次のコマンドを実行してください。
claude mcp add --transport http --scope user astronotes ${$("accountAiUrl").textContent}
追加したら、/mcp からログインする方法を教えてください。ログインと許可は私がします。`;
for (const [id, text] of [["accountAiCodeAsk", codeRequest], ["accountAiCopy", () => $("accountAiUrl").textContent], ["accountAiMuseAsk", museRequest], ["accountAiMuseCopy", () => $("accountAiMuseId").textContent]]) $(id).onclick = async () => {
  const label = $(id).dataset.label ||= $(id).textContent;
  $(id).textContent = await copyText(text()) ? "コピーしました" : "コピーできませんでした";
  setTimeout(() => { $(id).textContent = label; }, 2000);
};
export {loadConnectedAi};
