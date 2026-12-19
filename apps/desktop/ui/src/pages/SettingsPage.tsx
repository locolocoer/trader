import { useState, type JSX, type ReactNode } from "react";
import type { SessionUser } from "@trader/shared/api";
import {
  buildHoldingsCsv, buildMonthlySummaryCsv, buildPerformanceCsv, buildPlanHistoryCsv,
  buildPlansCsv, buildTransactionsCsv,
} from "@trader/shared/ledger-export";
import { useTraderApi } from "../context";
import { downloadTextFile } from "../download";
import { todayShanghai } from "../format";
import { useFundDashboard } from "../hooks";
import { PageHeader } from "../shell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useTheme, type ThemePreference } from "../theme";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟随系统" },
];

const EXPORT_OPTIONS = [
  { key: "holdings", label: "导出持仓与基金", hint: "当前份额、净值、成本、收益与占比", suffix: "holdings", build: buildHoldingsCsv },
  { key: "transactions", label: "导出交易流水", hint: "含期初、定投、手动交易与份额待确认", suffix: "transactions", build: buildTransactionsCsv },
  { key: "plans", label: "导出定投计划", hint: "计划金额、频率、状态与汇总", suffix: "plans", build: buildPlansCsv },
  { key: "plan-history", label: "导出定投历史", hint: "每期计划状态、金额、份额与净值", suffix: "plan-history", build: buildPlanHistoryCsv },
  { key: "performance", label: "导出每日收益记录", hint: "账户日总市值、净流入、当日与累计收益", suffix: "daily-performance", build: buildPerformanceCsv },
  { key: "monthly", label: "导出月度收益汇总", hint: "每月收益、收益日数和最佳/最差单日", suffix: "monthly-summary", build: buildMonthlySummaryCsv },
] as const;

export function SettingsPage({ user, version, updatePanel, onLoggedOut }: {
  user: SessionUser;
  version?: string;
  updatePanel?: ReactNode;
  onLoggedOut: () => void;
}): JSX.Element {
  const api = useTraderApi();
  const { preference, setPreference } = useTheme();
  const { data: dashboard, loading: dashboardLoading, error: dashboardError, reload: reloadDashboard } = useFundDashboard(api);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const exportLedger = (option: (typeof EXPORT_OPTIONS)[number]): void => {
    if (!dashboard) return;
    try {
      const date = todayShanghai();
      const filename = `nasdaq100-${option.suffix}-${date}.csv`;
      downloadTextFile(filename, option.build(dashboard));
      setExportNotice({ tone: "success", text: `已生成 ${filename}。若浏览器没有开始下载，请检查下载权限。` });
    } catch (cause) {
      setExportNotice({ tone: "error", text: `导出失败：${cause instanceof Error ? cause.message : String(cause)}` });
    }
  };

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
      <PageHeader eyebrow="SETTINGS" title="设置" subtitle="账户、外观、数据导出与数据来源。" />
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
      <section className="panel export-panel">
        <div className="panel-head export-panel-head">
          <div>
            <h3>导出账本 CSV</h3>
            <span className="muted">文件在本机生成，带 BOM 的 UTF-8 CSV 可直接用 Excel 打开；仅导出当前账户，盘中预估不会写入账本。</span>
          </div>
          <div className="export-head-actions">
            {dashboard && <span className="muted">数据截至 {dashboard.asOf}</span>}
            <button type="button" className="btn small" disabled={dashboardLoading} onClick={() => void reloadDashboard()}>
              {dashboardLoading ? "读取中…" : "刷新数据"}
            </button>
          </div>
        </div>
        {dashboard ? (
          <div className="export-grid">
            {EXPORT_OPTIONS.map((option) => (
              <button type="button" className="export-card" key={option.key} onClick={() => exportLedger(option)}>
                <span className="export-card-title">{option.label}</span>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        ) : dashboardLoading ? (
          <div className="loading-panel"><span className="spinner" aria-hidden="true" />正在读取账本数据…</div>
        ) : (
          <div className="empty-panel compact">
            <div className="error-note">账本数据读取失败：{dashboardError ?? "未知错误"}</div>
            <button type="button" className="btn small" onClick={() => void reloadDashboard()}>重试</button>
          </div>
        )}
        {exportNotice && (
          <div className={`notice-banner export-notice ${exportNotice.tone}`} role={exportNotice.tone === "error" ? "alert" : "status"}>
            <span>{exportNotice.text}</span>
            <button type="button" className="link-button" onClick={() => setExportNotice(null)}>关闭</button>
          </div>
        )}
      </section>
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
