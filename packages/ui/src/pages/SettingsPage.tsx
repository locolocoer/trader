import { useState, type JSX, type ReactNode } from "react";
import type { SessionUser } from "@trader/shared/api";
import { useTraderApi } from "../context";
import { PageHeader } from "../shell";

export function SettingsPage({ user, version, updatePanel, onLoggedOut }: {
  user: SessionUser;
  version?: string;
  updatePanel?: ReactNode;
  onLoggedOut: () => void;
}): JSX.Element {
  const api = useTraderApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const logout = async (): Promise<void> => {
    if (!window.confirm("退出当前账户？")) return;
    setBusy(true);
    setError("");
    try {
      await api.logout();
      onLoggedOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader eyebrow="SETTINGS" title="设置" subtitle="账户、版本与数据来源。" />
      <div className="two-col">
        <section className="panel">
          <div className="panel-head"><div><h3>账户</h3><span className="muted">Web 与桌面端使用同一份云端数据</span></div></div>
          <div className="setting-list">
            <div><span>当前用户</span><strong>{user.name || `用户 ${user.id}`}</strong></div>
            <div><span>账户编号</span><strong>{user.unionId || user.id}</strong></div>
            <div><span>版本</span><strong>{version ?? "—"}</strong></div>
          </div>
          {error && <div className="error-note">{error}</div>}
          <div className="settings-actions"><button type="button" className="btn danger" disabled={busy} onClick={() => void logout()}>{busy ? "退出中…" : "退出登录"}</button></div>
        </section>

        <section className="panel">
          <div className="panel-head"><div><h3>数据与执行说明</h3><span className="muted">当前系统只做记账和计划提醒</span></div></div>
          <div className="setting-list">
            <div><span>基金识别与净值</span><strong>天天基金（东方财富）公开数据</strong></div>
            <div><span>行情走势</span><strong>公开行情与指数历史数据</strong></div>
            <div><span>定投执行</span><strong>到期按公布净值生成买入记录</strong></div>
            <div><span>实际扣款</span><strong>仍需在基金平台自行设置或手动申购</strong></div>
            <div><span>旧数据</span><strong>旧版登记数据只读保留，不参与基金账本</strong></div>
          </div>
        </section>
      </div>
      {updatePanel}
    </div>
  );
}
