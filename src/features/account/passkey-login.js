import {$} from '../../ui/presentation-helpers.js';
import {store} from '../../app/browser-state.js';
import {apiTransport} from './session-and-access.js';
import {wantsRemember} from './remember-and-token.js';
import {onLoggedIn} from './login-session.js';
import {authFail} from './auth-panels.js';
const b64uToBuf = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const bufToB64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// 一度入れた端末では、次に開いたときも入ったままにする
$("rememberMe").checked = store.get("sorami.remember", false);
$("rememberMe").onchange = (e) => store.set("sorami.remember", e.target.checked);

$("passkeyLogin").onclick = async () => {
  $("authErr").hidden = true;
  try {
    const { challengeId, options } = await apiTransport("POST", "/passkey/login/begin", {});
    const cred = await navigator.credentials.get({ publicKey: {
      ...options, challenge: b64uToBuf(options.challenge),
      allowCredentials: (options.allowCredentials || []).map((c) => ({ ...c, id: b64uToBuf(c.id) })) } });
    const res = await apiTransport("POST", "/passkey/login/finish", { challengeId, remember: wantsRemember(), response: {
      id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type,
      response: {
        clientDataJSON: bufToB64u(cred.response.clientDataJSON),
        authenticatorData: bufToB64u(cred.response.authenticatorData),
        signature: bufToB64u(cred.response.signature),
        userHandle: cred.response.userHandle ? bufToB64u(cred.response.userHandle) : null,
      },
      clientExtensionResults: cred.getClientExtensionResults() } });
    await onLoggedIn(res);
  } catch (e) {
    // 取り消し・時間切れ・使えるパスキーが無い、は同じ名前で来て区別できない。黙ると何も起きないように見える（2026-12-27）
    authFail($("authErr"), e.name === "NotAllowedError" ? "パスキーでのログインは完了していません。もう一度試すか、パスワードでログインしてください" : e.message);
  }
};
$("pwLogin").onclick = async () => {
  $("authErr").hidden = true;
  try { await onLoggedIn(await apiTransport("POST", "/login",
    { loginId: $("authId").value, password: $("authPw").value, remember: wantsRemember() })); }
  catch (e) { authFail($("authErr"), e.message); }
  finally { $("authPw").value = ""; }
};
// サーバー（api/src/auth.js の checkPassword）と同じ規則。**判定の正本はサーバー。**
// ここで見るのは、往復させる前に理由を言うため。文言も揃えてある。
// サーバー（api/src/auth.js の LOGIN_ID_RE）と同じ。判定の正本はサーバー。
export {b64uToBuf,bufToB64u};
