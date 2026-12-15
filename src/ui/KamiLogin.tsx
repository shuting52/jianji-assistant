import { useState } from "react";
import {
  activateKami,
  formatKamiExpiry,
  getMachineCode,
  shortMachineCode,
  storeSession,
  tierLabel,
  type KamiSession,
} from "../kami/kamiAuth";
import "./kamiLogin.css";

export function KamiLogin({
  initialError,
  onSuccess,
}: {
  initialError?: string;
  onSuccess: (session: KamiSession) => void;
}) {
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError ?? "");
  const machine = shortMachineCode(getMachineCode());

  const submit = async () => {
    const value = key.trim();
    if (!value) {
      setError("请先输入卡密。");
      return;
    }
    setBusy(true);
    setError("");
    const result = await activateKami(value);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    storeSession(remember ? result.session : null);
    onSuccess(result.session);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setKey(text.trim());
    } catch {
      setError("读取剪贴板失败，请手动粘贴卡密。");
    }
  };

  return (
    <main className="kami-login" aria-label="剪辑助手工具卡密登录">
      <div className="kami-lanterns" aria-hidden="true">
        <span className="kami-lantern">福</span>
        <span className="kami-lantern tall">剪</span>
        <span className="kami-lantern">辑</span>
        <span className="kami-lantern tall">福</span>
      </div>
      <div className="kami-year" aria-hidden="true">2027</div>
      <section className="kami-card">
        <div className="kami-brand-mark" aria-hidden="true">✦</div>
        <h1>剪辑助手工具</h1>
        <p className="kami-subtitle">2027 新年版 · 输入卡密登录</p>
        <label className="kami-field">
          <span>卡密</span>
          <span className="kami-input-row">
            <input
              value={key}
              onChange={(event) => setKey(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !busy) void submit();
              }}
              placeholder="请输入卡密"
              autoComplete="off"
              autoFocus
              spellCheck={false}
              data-testid="kami-key-input"
            />
            <button type="button" className="kami-paste" onClick={() => void paste()}>
              粘贴
            </button>
          </span>
        </label>
        <label className="kami-remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>记住卡密，下次自动登录</span>
        </label>
        {error ? (
          <p className="kami-error" role="alert">{error}</p>
        ) : null}
        <button
          type="button"
          className="kami-submit"
          disabled={busy}
          onClick={() => void submit()}
          data-testid="kami-login-button"
        >
          {busy ? "正在验证…" : "登录"}
        </button>
        <p className="kami-machine">本机机器码 {machine} · 卡密将绑定本机</p>
        <p className="kami-hint">换电脑或重装后登录提示绑定不符时，请联系管理员在卡密后台强制解绑。</p>
      </section>
    </main>
  );
}

export function KamiBadge({
  session,
  onLogout,
}: {
  session: KamiSession;
  onLogout: () => void;
}) {
  return (
    <div className="kami-badge" aria-label="卡密授权状态">
      <span>
        {tierLabel(session.tier)} · {formatKamiExpiry(session)}
        {session.offline ? " · 离线模式" : ""}
      </span>
      <button type="button" onClick={onLogout}>退出登录</button>
    </div>
  );
}
