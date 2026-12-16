import { useState, type FormEvent, type JSX } from "react";
import type { TraderApi } from "@trader/shared/api";
import type { SessionUser } from "@trader/shared/api";

export function LoginScreen({ api, onAuthed, productName = "多资产定投监控台" }: {
  api: TraderApi;
  onAuthed: (user: SessionUser) => void;
  productName?: string;
}): JSX.Element {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError("");
    if (!password.trim()) {
      setError("请输入访问口令");
      return;
    }
    setBusy(true);
    try {
      await api.login(password);
      const user = await api.session();
      if (!user) throw new Error("登录未生效，请重试");
      onAuthed(user);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-mark" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 34l10-11 8 6 8-13 10 6" />
            <path d="M6 40h36" />
            <circle cx="16" cy="23" r="2" fill="currentColor" stroke="none" />
            <circle cx="24" cy="29" r="2" fill="currentColor" stroke="none" />
            <circle cx="32" cy="16" r="2" fill="currentColor" stroke="none" />
          </svg>
        </div>
        <span className="eyebrow">FUND LEDGER · DCA</span>
        <h1>{productName}</h1>
        <p className="login-subtitle">按现有资产配置分类管理每一只基金；净值、收益、定投计划和交易流水都记在基金自己的账上。</p>
        <form className="login-form" onSubmit={(event) => void submit(event)}>
          <label htmlFor="login-password">访问口令</label>
          <input
            id="login-password"
            className="login-input"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="请输入网站访问口令"
          />
          {error && <div className="error-note">{error}</div>}
          <button type="submit" className="btn primary login-submit" disabled={busy}>{busy ? "正在登录…" : "进入账本"}</button>
        </form>
        <div className="login-foot">Web 与桌面端共用同一份基金账户数据 · 自动净值与定投记账</div>
      </div>
    </div>
  );
}
