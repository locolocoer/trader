import { useState, type JSX, type ReactNode } from "react";
import type { SessionUser } from "@trader/shared/api";
import { useTraderApi } from "../context";
import { PageHeader } from "../shell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useTheme, type ThemePreference } from "../theme";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟随系统" },
];

export function SettingsPage({ user, version, updatePanel, onLoggedOut }: {
  user: SessionUser;
  version?: string;
  updatePanel?: ReactNode;
  onLoggedOut: () => void;
}): JSX.Element {
  const api = useTraderApi();
  const { preference, setPreference } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmLogout, setConfirmLogout] = useState(false);

  const logout = async (): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      await api.logout();
      onLoggedOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
      setConfirmLogout(false);
    }
  };

  return (
    <div className="page">
      <PageHeader eyebrow="SETTINGS" title="设置" subtitle="账户、外观与数据来源。" />
      <section className="panel appearance-panel">
        <div className="panel-head">
          <div><h3>外观</h3><span className="muted">默认使用浅色外观；可以切换深色，或跟随系统显示设置。</span></div>
        </div>
        <div className="segmented appearance-switch" role="group" aria-label="外观主题">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={preference === option.value ? "active" : ""}
              aria-pressed={preference === option.value}
              onClick={() => setPreference(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>
      <div className="two-col">
        <section className="panel">
          <div className="panel-head"><div><h3>账户</h3><span className="muted">Web 与桌面端使用同一份云端数据</span></div></div>
          <div className="setting-list">
            <div><span>当前用户</span><strong>{user.name || `用户 ${user.id}`}</strong></div>
            <div><span>账户编号</span><strong>{user.unionId || user.id}</strong></div>
            <div><span>版本</span><strong>{version ?? "—"}</strong></div>
          </div>
          {error && <div className="error-note">{error}</div>}
          <div className="settings-actions"><button type="button" className="btn danger" disabled={busy} onClick={() => setConfirmLogout(true)}>{busy ? "退出中…" : "退出登录"}</button></div>
        </section>

        <section className="panel">
          <div className="panel-head"><div><h3>数据与执行说明</h3><span className="muted">当前系统只做记账和计划提醒</span></div></div>
          <div className="setting-list">
            <div><span>基金识别与净值</span><strong>天天基金（东方财富）公开数据</strong></div>
            <div><span>行情走势</span><strong>公开行情与指数历史数据</strong></div>
            <div><span>定投执行</span><strong>到期按公布净值生成买入记录</strong></div>
            <div><span>实际扣款</span><strong>仍需在基金平台自行设置或手动申购</strong></div>
            <div><span>旧版数据</span><strong>只做独立备份归档，不导入本软件</strong></div>
          </div>
        </section>
      </div>
      {updatePanel}
      <ConfirmDialog
        open={confirmLogout}
        title="退出当前账户"
        description="退出后需要重新输入访问口令，未保存的界面状态不会保留。"
        confirmLabel="退出"
        busy={busy}
        onCancel={() => { if (!busy) setConfirmLogout(false); }}
        onConfirm={() => void logout()}
      />
    </div>
  );
}
