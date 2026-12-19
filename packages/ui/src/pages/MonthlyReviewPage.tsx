import type { JSX } from "react";
import { useTraderApi } from "../context";
import { useFundDashboard } from "../hooks";
import { PageHeader } from "../shell";
import { MonthlyReviewPanel } from "../components/MonthlyReviewPanel";

export function MonthlyReviewPage(): JSX.Element {
  const api = useTraderApi();
  const { data, loading, error, reload } = useFundDashboard(api);

  const header = (
    <PageHeader
      eyebrow="MONTHLY REVIEW"
      title="月度收益"
      subtitle="按月回看正式收益、收益日历与基金贡献。"
      actions={(
        <button type="button" className="btn" disabled={loading} onClick={() => void reload()}>
          {loading ? "同步中…" : "刷新"}
        </button>
      )}
    />
  );

  if (loading && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel loading-panel"><span className="spinner" aria-hidden="true" />正在读取月度收益…</div>
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel">
          <div className="error-note">月度收益加载失败：{error}</div>
          <button type="button" className="btn" onClick={() => void reload()}>重试</button>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page">{header}</div>;

  return (
    <div className="page">
      {header}
      {error && <div className="notice-banner error" role="alert"><span>月度收益刷新失败：{error}</span></div>}
      <MonthlyReviewPanel
        performance={data.performance}
        fundPerformance={data.fundPerformance}
        funds={data.funds}
        showIntro={false}
      />
    </div>
  );
}
