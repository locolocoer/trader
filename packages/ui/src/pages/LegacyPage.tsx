import { useEffect, useState, type JSX } from "react";
import type { LegacySnapshot, TraderApi } from "@trader/shared/api";
import { useTraderApi } from "../context";
import { LineChart } from "../components/LineChart";
import { formatDateTime, formatMoney, formatSignedMoney } from "../format";
import { PageHeader } from "../shell";

const LEGACY_LABELS: { key: keyof LegacySnapshot["payload"]["holdings"]; label: string }[] = [
  { key: "csi300", label: "沪深300" },
  { key: "nasdaq", label: "纳指100（场内）" },
  { key: "nasdaqOtc", label: "纳指100（场外/联接）" },
  { key: "sp500", label: "标普500" },
  { key: "dividend", label: "标普红利低波50" },
  { key: "tech", label: "其他科技" },
  { key: "bond", label: "债券基金" },
  { key: "gold", label: "黄金" },
  { key: "cash", label: "现金" },
];

export function LegacyPage(): JSX.Element {
  const api: TraderApi = useTraderApi();
  const [snapshot, setSnapshot] = useState<LegacySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api.getLegacySnapshot()
      .then((data) => { if (active) setSnapshot(data); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api]);

  const header = (
    <PageHeader
      eyebrow="LEGACY ARCHIVE"
      title="旧数据"
      subtitle="旧版按资产桶登记的持仓和历史收益记录，只读保留。它们不参与新的基金账本和定投计算，也不会被自动迁移。"
    />
  );

  if (loading) return <div className="page">{header}<div className="panel empty-panel">正在读取旧数据…</div></div>;
  if (error) return <div className="page">{header}<div className="panel empty-panel"><div className="error-note">{error}</div></div></div>;
  if (!snapshot) {
    return <div className="page">{header}<div className="panel empty-panel"><h2>没有旧版登记数据</h2><p>这个账户从未使用过旧版的按资产桶登记。</p></div></div>;
  }

  const holdings = snapshot.payload.holdings;
  const holdingsRows = LEGACY_LABELS.map((item) => ({ ...item, value: Number(holdings[item.key] ?? 0) }));
  const holdingsTotal = holdingsRows.reduce((sum, row) => sum + row.value, 0);
  const records = [...snapshot.payload.performanceRecords].reverse();
  const entries = [...snapshot.payload.registrationEntries].reverse();
  const chartPoints = [...snapshot.payload.performanceRecords]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((record) => ({ label: record.date.slice(5).replace("-", "/"), value: record.totalValue }));

  return (
    <div className="page">
      {header}
      <div className="notice-panel">
        <strong>只读归档</strong>
        <span>这份数据是旧版七类资产汇总模式留下的，不是基金账户。新账本只使用基金代码和基金交易，不会把这里的金额猜测成某只基金。</span>
      </div>

      <div className="metric-grid metric-grid-4">
        <div className="metric-card"><span>旧版持仓合计</span><strong>{formatMoney(holdingsTotal)}</strong><small>汇总口径，仅展示</small></div>
        <div className="metric-card"><span>旧版月可投资金</span><strong>{formatMoney(snapshot.payload.surplus)}</strong><small>只读</small></div>
        <div className="metric-card"><span>历史收益记录</span><strong>{snapshot.payload.performanceRecords.length}</strong><small>条</small></div>
        <div className="metric-card"><span>旧版登记明细</span><strong>{snapshot.payload.registrationEntries.length}</strong><small>最近保存 {formatDateTime(snapshot.updatedAt)}</small></div>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head"><div><h3>旧版当前持仓</h3><span className="muted">按旧资产桶汇总；不会自动变成基金账户</span></div></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>旧资产桶</th><th className="num">金额</th></tr></thead>
              <tbody>
                {holdingsRows.map((row) => (
                  <tr key={row.key}><td>{row.label}</td><td className="num">{formatMoney(row.value)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><th>合计</th><th className="num">{formatMoney(holdingsTotal)}</th></tr></tfoot>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><div><h3>旧版总市值记录</h3><span className="muted">只读；用于对照旧版历史，不参与新收益</span></div></div>
          {chartPoints.length > 1 ? (
            <LineChart series={[{ name: "旧版总市值", color: "#94a3b8", points: chartPoints }]} height={260} formatValue={(value) => value >= 1000 ? value.toFixed(0) : value.toFixed(2)} />
          ) : <div className="empty-panel compact">历史记录不足，无法绘制曲线</div>}
          <div className="table-wrap legacy-table">
            <table className="data-table">
              <thead><tr><th>日期</th><th className="num">总市值</th><th className="num">净出入</th><th>备注</th></tr></thead>
              <tbody>
                {records.slice(0, 60).map((record, index) => (
                  <tr key={`${record.date}-${index}`}>
                    <td>{record.date}</td>
                    <td className="num">{formatMoney(record.totalValue)}</td>
                    <td className={`num ${record.netFlow > 0 ? "is-positive" : record.netFlow < 0 ? "is-negative" : ""}`}>{formatSignedMoney(record.netFlow)}</td>
                    <td>{record.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {records.length > 60 && <div className="table-foot">仅显示最近 60 条，共 {records.length} 条</div>}
          </div>
        </section>
      </div>

      <section className="panel">
        <details>
          <summary className="details-summary"><strong>旧版登记明细</strong><span>{entries.length} 条 · 点击展开</span></summary>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>登记日期</th><th>最后修改</th><th className="num">总市值</th><th className="num">净出入</th><th>备注</th></tr></thead>
              <tbody>
                {entries.slice(0, 80).map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.date}</td>
                    <td>{formatDateTime(entry.updatedAt ?? entry.createdAt)}</td>
                    <td className="num">{formatMoney(entry.totalValue)}</td>
                    <td className="num">{formatSignedMoney(entry.netFlow)}</td>
                    <td>{entry.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {entries.length > 80 && <div className="table-foot">仅显示最近 80 条，共 {entries.length} 条</div>}
          </div>
        </details>
      </section>
    </div>
  );
}
