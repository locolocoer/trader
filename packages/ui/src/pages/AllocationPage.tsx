import { useState, type JSX } from "react";
import { FUND_ALLOCATION_META, type FundAllocationKey } from "@trader/shared/contracts/fund";
import { describePlanFrequency } from "@trader/shared/fund";
import { useTraderApi, useAppNavigation } from "../context";
import { useFundDashboard } from "../hooks";
import {
  formatDateTime, formatMoney, formatNumber, formatPercent, formatSignedMoney, formatWeight, toneClass,
} from "../format";
import { PageHeader } from "../shell";

export function AllocationPage(): JSX.Element {
  const api = useTraderApi();
  const navigate = useAppNavigation();
  const { data, setData, loading, error, reload } = useFundDashboard(api);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState("");

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    setActionError("");
    try {
      setData(await api.refreshFunds());
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const changeCategory = async (code: string, allocationKey: FundAllocationKey): Promise<void> => {
    setActionError("");
    try {
      await api.setFundAllocation(code, allocationKey);
      await reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const removeTransaction = async (id: number): Promise<void> => {
    if (!window.confirm("删除这条手动补录的交易记录？定投自动生成的记录不能在这里删除。")) return;
    setActionError("");
    try {
      await api.deleteTransaction(id);
      await reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const header = (
    <PageHeader
      eyebrow="PORTFOLIO"
      title="资产配置"
      subtitle="现有分类保留不变；每只基金归入其中一个分类，并拥有自己的账本和定投计划。"
      actions={(
        <>
          <button type="button" className="btn" disabled={refreshing} onClick={() => void refresh()}>
            {refreshing ? "同步中…" : "刷新净值并执行计划"}
          </button>
          <button type="button" className="btn primary" onClick={() => navigate("plans")}>管理定投计划</button>
        </>
      )}
    />
  );

  if (loading && !data) {
    return <div className="page">{header}<div className="panel empty-panel">正在读取基金账本…</div></div>;
  }
  if (error && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel">
          <div className="error-note">基金账本加载失败：{error}</div>
          <button type="button" className="btn" onClick={() => void reload()}>重试</button>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page">{header}</div>;

  const summary = data.performance.summary;
  const hasAnyFund = data.funds.length > 0 || data.plans.length > 0;

  return (
    <div className="page">
      {header}
      {actionError && <div className="error-note">{actionError}</div>}
      {error && <div className="error-note">{error}</div>}

      <div className="metric-grid metric-grid-4">
        <div className="metric-card">
          <span>基金账本市值</span>
          <strong>{formatMoney(data.total.marketValue)}</strong>
          <small>{data.funds.length} 只基金 · {data.plans.length} 个定投计划</small>
        </div>
        <div className="metric-card">
          <span>基金持仓成本</span>
          <strong>{formatMoney(data.total.costBasis)}</strong>
          <small>累计买入 {formatMoney(data.total.totalBuyCost)}</small>
        </div>
        <div className="metric-card">
          <span>基金累计收益</span>
          <strong className={toneClass(data.total.totalPnl)}>{formatSignedMoney(data.total.totalPnl)}</strong>
          <small className={toneClass(data.total.totalReturn)}>{formatPercent(data.total.totalReturn)} · 含已卖出 {formatSignedMoney(data.total.realizedPnl)}</small>
        </div>
        <div className="metric-card">
          <span>时间加权收益 TWR</span>
          <strong className={toneClass(summary.cumulativeReturn)}>{formatPercent(summary.cumulativeReturn)}</strong>
          <small>净值更新 {formatDateTime(data.navUpdatedAt)}</small>
        </div>
      </div>

      {!hasAnyFund ? (
        <div className="panel empty-panel">
          <div className="empty-icon">账</div>
          <h2>还没有基金账户</h2>
          <p>先在定投计划页添加一只基金，设置每期金额；定投计划或手动补录交易后，基金会按所属分类出现在这里。</p>
          <button type="button" className="btn primary" onClick={() => navigate("plans")}>去添加基金和定投计划</button>
        </div>
      ) : (
        <div className="fund-category-list">
          {data.categories.map((category) => (
            <section className="fund-category" key={category.key}>
              <div className="fund-category-head">
                <div className="fund-category-name">
                  <span className="fund-category-dot" style={{ background: category.color }} />
                  <div>
                    <strong>{category.label}</strong>
                    <span>
                      {category.target === null ? "无目标比例" : `目标 ${category.target}%`} · 组合占比 {formatWeight(category.weight)} · {category.fundCount} 只基金
                    </span>
                  </div>
                </div>
                <div className="fund-category-total">
                  <strong>{formatMoney(category.marketValue)}</strong>
                  <span className={toneClass(category.profit)}>{formatSignedMoney(category.profit)}</span>
                </div>
              </div>

              {category.funds.length === 0 ? (
                <p className="fund-hint">该分类暂无基金账户。<button type="button" className="link-button" onClick={() => navigate("plans")}>去定投计划添加</button></p>
              ) : (
                <div className="fund-accounts">
                  {category.funds.map((fund) => {
                    const plans = data.plans.filter((plan) => plan.fundCode === fund.code);
                    const transactions = data.transactions.filter((tx) => tx.fundCode === fund.code);
                    return (
                      <details className="fund-account" key={fund.code}>
                        <summary>
                          <span className="fund-account-title">
                            <strong>{fund.name}</strong>
                            <small>{fund.code} · {fund.assetClassLabel}{fund.company ? ` · ${fund.company}` : ""}</small>
                          </span>
                          <span className="fund-account-quote">
                            {formatMoney(fund.marketValue)}
                            <small className={toneClass(fund.totalPnl)}>{formatSignedMoney(fund.totalPnl)}（{formatPercent(fund.totalReturn)}）</small>
                          </span>
                          <span className="fund-account-plan-count">{plans.length > 0 ? `定投 ${plans.length} 个` : "未设定投"} · 净值 {formatNumber(fund.latestNav, 4)}</span>
                        </summary>
                        <div className="fund-account-body">
                          <div className="fund-account-grid">
                            <div><span>持有份额</span><strong>{formatNumber(fund.shares, 2)}</strong></div>
                            <div><span>持仓成本</span><strong>{formatMoney(fund.costBasis)}</strong><small>平均成本 {formatNumber(fund.avgCost, 4)}</small></div>
                            <div><span>最新净值</span><strong>{formatNumber(fund.latestNav, 4)}</strong><small>{fund.navDate ?? "—"}</small></div>
                            <div><span>持仓收益</span><strong className={toneClass(fund.holdingPnl)}>{formatSignedMoney(fund.holdingPnl)}</strong><small>{formatPercent(fund.holdingReturn)}</small></div>
                            <div><span>已实现收益</span><strong className={toneClass(fund.realizedPnl)}>{formatSignedMoney(fund.realizedPnl)}</strong></div>
                            <div><span>累计收益</span><strong className={toneClass(fund.totalPnl)}>{formatSignedMoney(fund.totalPnl)}</strong><small>{formatPercent(fund.totalReturn)}</small></div>
                            <div><span>所属分类</span>
                              <select value={fund.allocationKey} onChange={(event) => void changeCategory(fund.code, event.target.value as FundAllocationKey)}>
                                {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}</option>)}
                              </select>
                            </div>
                          </div>

                          <div className="fund-account-section">
                            <div className="fund-account-section-head">
                              <strong>定投计划</strong>
                              <button type="button" className="link-button" onClick={() => navigate("plans")}>管理计划</button>
                            </div>
                            {plans.length === 0 ? <p className="fund-hint">尚未设置定投计划。</p> : (
                              <div className="fund-plan-list">
                                {plans.map((plan) => (
                                  <div className={`fund-plan ${plan.enabled ? "" : "fund-plan-off"}`} key={plan.id}>
                                    <div className="fund-plan-main">
                                      <div><strong>{formatMoney(plan.amount)}</strong><small>{describePlanFrequency(plan)}{plan.platform ? ` · ${plan.platform}` : ""}</small></div>
                                      <div className="fund-plan-amount"><strong>{plan.nextExecutionDate ?? "已结束"}</strong><span>下一计划 · 最近 {plan.lastExecutedDate ?? "—"}</span></div>
                                    </div>
                                    <div className="fund-plan-meta">
                                      {plan.pendingCount > 0 && <span className="fund-warn">待执行 {plan.pendingCount} 期</span>}
                                      {!plan.enabled && <span>已停用</span>}
                                      {!plan.autoExecute && <span>仅记录不自动买入</span>}
                                      {plan.note && <span>{plan.note}</span>}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="fund-account-section">
                            <div className="fund-account-section-head"><strong>交易流水</strong><span>{transactions.length} 笔</span></div>
                            {transactions.length === 0 ? <p className="fund-hint">暂无交易记录。</p> : (
                              <div className="table-wrap fund-account-tx">
                                <table className="data-table">
                                  <thead><tr><th>日期</th><th>方向</th><th>金额</th><th>份额</th><th>净值</th><th>来源</th><th /></tr></thead>
                                  <tbody>
                                    {transactions.slice(0, 30).map((tx) => (
                                      <tr key={tx.id}>
                                        <td>{tx.date}</td>
                                        <td className={tx.kind === "buy" ? "is-positive" : "is-negative"}>{tx.kind === "buy" ? "买入" : "卖出"}</td>
                                        <td>{formatMoney(tx.amount)}</td>
                                        <td>{formatNumber(tx.shares, 4)}</td>
                                        <td>{formatNumber(tx.nav, 4)}</td>
                                        <td>{tx.source === "plan" ? `定投${tx.scheduledDate ? ` ${tx.scheduledDate}` : ""}` : "手动"}</td>
                                        <td>{tx.source === "manual" && <button type="button" className="link-button danger" onClick={() => void removeTransaction(tx.id)}>删除</button>}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </div>
                      </details>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
