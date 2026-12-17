import { useMemo, useState, type JSX } from "react";
import type {
  FundAuditReport, FundPendingOrder, FundTransaction, FundTransactionKind,
} from "@trader/shared/contracts/fund";
import { useTraderApi } from "../context";
import { formatDateTime, formatMoney, formatNumber } from "../format";
import { useFundAudit } from "../hooks";
import { PageHeader } from "../shell";
import { Drawer } from "../components/Drawer";

type AuditSource = "manual" | "plan" | "opening" | "pending";

type AuditRow = {
  key: string;
  recordId: number;
  type: "transaction" | "pending";
  record: FundTransaction | FundPendingOrder;
  date: string;
  fundCode: string;
  source: AuditSource;
  direction: FundTransactionKind;
  planId: number | null;
  scheduledDate: string | null;
  amount: number;
  shares: number | null;
  nav: number | null;
  fee: number | null;
  platform: string | null;
  note: string | null;
  createdAt: string;
};

const SOURCE_LABELS: Record<AuditSource, string> = {
  manual: "手动补录",
  plan: "定投",
  opening: "期初持仓",
  pending: "份额待确认",
};

const SOURCE_OPTIONS: { value: AuditSource; label: string }[] = [
  { value: "manual", label: SOURCE_LABELS.manual },
  { value: "plan", label: SOURCE_LABELS.plan },
  { value: "opening", label: SOURCE_LABELS.opening },
  { value: "pending", label: SOURCE_LABELS.pending },
];

function buildRows(report: FundAuditReport): AuditRow[] {
  const transactions: AuditRow[] = report.transactions.map((transaction) => ({
    key: `tx-${transaction.id}`,
    recordId: transaction.id,
    type: "transaction",
    record: transaction,
    date: transaction.date,
    fundCode: transaction.fundCode,
    source: transaction.source,
    direction: transaction.kind,
    planId: transaction.planId,
    scheduledDate: transaction.scheduledDate,
    amount: transaction.amount,
    shares: transaction.shares,
    nav: transaction.nav,
    fee: transaction.fee,
    platform: transaction.platform,
    note: transaction.note,
    createdAt: transaction.createdAt,
  }));
  const pending: AuditRow[] = report.pendingOrders.map((order) => ({
    key: `pending-${order.id}`,
    recordId: order.id,
    type: "pending",
    record: order,
    date: order.scheduledDate,
    fundCode: order.fundCode,
    source: "pending",
    direction: "buy",
    planId: order.planId,
    scheduledDate: order.scheduledDate,
    amount: order.amount,
    shares: null,
    nav: null,
    fee: null,
    platform: order.platform,
    note: order.note,
    createdAt: order.createdAt,
  }));
  return [...transactions, ...pending].sort((left, right) =>
    right.date.localeCompare(left.date)
    || right.createdAt.localeCompare(left.createdAt)
    || right.recordId - left.recordId,
  );
}

function sourceClass(source: AuditSource): string {
  if (source === "pending") return "tag tag-warn";
  if (source === "plan") return "tag tag-on";
  return "tag";
}

function directionLabel(row: AuditRow): string {
  if (row.type === "pending") return "买入待确认";
  if (row.source === "opening") return "期初";
  return row.direction === "buy" ? "买入" : "卖出";
}

export function AuditPage(): JSX.Element {
  const api = useTraderApi();
  const { data, loading, error, reload } = useFundAudit(api);
  const [fundCode, setFundCode] = useState("");
  const [source, setSource] = useState<AuditSource | "">("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [snapshot, setSnapshot] = useState<AuditRow | null>(null);

  const fundMap = useMemo(
    () => new Map((data?.funds ?? []).map((fund) => [fund.code, fund])),
    [data],
  );
  const fundOptions = useMemo(
    () => [...(data?.funds ?? [])].sort((left, right) => left.name.localeCompare(right.name, "zh-CN")),
    [data],
  );
  const rows = useMemo(() => (data ? buildRows(data) : []), [data]);
  const filteredRows = useMemo(() => rows.filter((row) => (
    (!fundCode || row.fundCode === fundCode)
    && (!source || row.source === source)
    && (!fromDate || row.date >= fromDate)
    && (!toDate || row.date <= toDate)
  )), [rows, fundCode, source, fromDate, toDate]);
  const hasFilters = Boolean(fundCode || source || fromDate || toDate);

  const fundName = (code: string): string => fundMap.get(code)?.name ?? code;
  const resetFilters = (): void => {
    setFundCode("");
    setSource("");
    setFromDate("");
    setToDate("");
  };

  const header = (
    <PageHeader
      eyebrow="AUDIT"
      title="审计"
      subtitle="只读查看全部基金的交易、期初持仓、定投执行和份额待确认记录，用于核对账本。"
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
        <div className="panel loading-panel"><span className="spinner" aria-hidden="true" />正在读取审计记录…</div>
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel">
          <div className="error-note">审计数据加载失败：{error}</div>
          <button type="button" className="btn" onClick={() => void reload()}>重试</button>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page">{header}</div>;

  return (
    <div className="page">
      {header}
      {error && <div className="notice-banner error" role="alert"><span>审计数据刷新失败：{error}</span></div>}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>筛选条件</h3>
            <span className="muted">共 {rows.length} 条记录，当前显示 {filteredRows.length} 条</span>
          </div>
          <button type="button" className="btn small" disabled={!hasFilters} onClick={resetFilters}>重置筛选</button>
        </div>
        <div className="audit-filter-grid">
          <div className="field">
            <label htmlFor="audit-fund-filter">基金</label>
            <select id="audit-fund-filter" value={fundCode} onChange={(event) => setFundCode(event.target.value)}>
              <option value="">全部基金</option>
              {fundOptions.map((fund) => (
                <option key={fund.code} value={fund.code}>{fund.name} · {fund.code}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="audit-source-filter">来源</label>
            <select id="audit-source-filter" value={source} onChange={(event) => setSource(event.target.value as AuditSource | "")}>
              <option value="">全部来源</option>
              {SOURCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="audit-from-filter">开始日期</label>
            <input id="audit-from-filter" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="audit-to-filter">结束日期</label>
            <input id="audit-to-filter" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>交易与定投记录</h3>
            <span className="muted">按日期倒序排列；快照展示接口返回的原始记录。</span>
          </div>
          <span className="muted">截至 {data.asOf}</span>
        </div>
        {filteredRows.length === 0 ? (
          <div className="inline-empty">
            <strong>{rows.length === 0 ? "还没有可审计的记录" : "没有符合筛选条件的记录"}</strong>
            <span>{rows.length === 0 ? "添加基金、补录交易或设置定投后，这里会出现完整记录。" : "调整基金、日期或来源条件后再看看。"}</span>
          </div>
        ) : (
          <div className="table-wrap audit-table-wrap">
            <table className="data-table audit-table" aria-label="交易与定投审计记录">
              <thead>
                <tr>
                  <th>日期</th>
                  <th>基金</th>
                  <th>来源</th>
                  <th>类型</th>
                  <th>计划</th>
                  <th className="num">金额</th>
                  <th className="num">份额</th>
                  <th className="num">净值</th>
                  <th className="num">手续费</th>
                  <th>快照</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.key} className={row.type === "pending" ? "pending-order-row" : undefined}>
                    <td>
                      {row.date}
                      {row.scheduledDate && row.scheduledDate !== row.date && (
                        <small className="audit-sub">期次 {row.scheduledDate}</small>
                      )}
                    </td>
                    <td>
                      <span className="audit-fund">
                        <strong>{fundName(row.fundCode)}</strong>
                        <small>{row.fundCode}</small>
                      </span>
                    </td>
                    <td><span className={sourceClass(row.source)}>{SOURCE_LABELS[row.source]}</span></td>
                    <td>{directionLabel(row)}</td>
                    <td>{row.planId === null ? "—" : `#${row.planId}`}</td>
                    <td className="num">{formatMoney(row.amount)}</td>
                    <td className="num">{row.shares === null ? "—" : formatNumber(row.shares, 4)}</td>
                    <td className="num">{row.nav === null ? "—" : formatNumber(row.nav, 4)}</td>
                    <td className="num">{row.fee === null ? "—" : formatMoney(row.fee)}</td>
                    <td>
                      <button type="button" className="link-button" aria-label={`查看 ${fundName(row.fundCode)} ${row.date} 的审计快照`} onClick={() => setSnapshot(row)}>
                        查看
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="table-foot">显示 {filteredRows.length} / {rows.length} 条</div>
      </section>

      <Drawer
        open={snapshot !== null}
        title="审计快照"
        subtitle={snapshot ? `${fundName(snapshot.fundCode)} · ${snapshot.date}` : undefined}
        onClose={() => setSnapshot(null)}
      >
        {snapshot && (
          <div className="drawer-body audit-snapshot">
            <dl className="audit-snapshot-grid">
              <div><dt>记录类型</dt><dd>{snapshot.type === "pending" ? "份额待确认订单" : "交易记录"}</dd></div>
              <div><dt>来源</dt><dd>{SOURCE_LABELS[snapshot.source]}</dd></div>
              <div><dt>类型</dt><dd>{directionLabel(snapshot)}</dd></div>
              <div><dt>日期</dt><dd>{snapshot.date}</dd></div>
              <div><dt>计划编号</dt><dd>{snapshot.planId === null ? "—" : `#${snapshot.planId}`}</dd></div>
              <div><dt>计划期次</dt><dd>{snapshot.scheduledDate ?? "—"}</dd></div>
              <div><dt>金额</dt><dd>{formatMoney(snapshot.amount)}</dd></div>
              <div><dt>份额</dt><dd>{snapshot.shares === null ? "—" : formatNumber(snapshot.shares, 4)}</dd></div>
              <div><dt>净值</dt><dd>{snapshot.nav === null ? "—" : formatNumber(snapshot.nav, 4)}</dd></div>
              <div><dt>手续费</dt><dd>{snapshot.fee === null ? "—" : formatMoney(snapshot.fee)}</dd></div>
              <div><dt>平台</dt><dd>{snapshot.platform || "—"}</dd></div>
              <div><dt>备注</dt><dd>{snapshot.note || "—"}</dd></div>
              <div><dt>创建时间</dt><dd>{formatDateTime(snapshot.createdAt)}</dd></div>
              <div><dt>记录编号</dt><dd>#{snapshot.recordId}</dd></div>
            </dl>
            <div className="audit-json-head">
              <strong>原始记录</strong>
              <span>接口返回的只读快照</span>
            </div>
            <pre className="audit-json">{JSON.stringify(snapshot.record, null, 2)}</pre>
          </div>
        )}
      </Drawer>
    </div>
  );
}
