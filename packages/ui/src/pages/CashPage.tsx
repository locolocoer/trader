import { useEffect, useRef, useState, type FormEvent, type JSX } from "react";
import { useTraderApi } from "../context";
import { useCashAccount } from "../hooks";
import { formatDateTime, formatMoney } from "../format";
import { PageHeader } from "../shell";

export function CashPage(): JSX.Element {
  const api = useTraderApi();
  const { account, setAccount, loading, error } = useCashAccount(api);
  const [balanceInput, setBalanceInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [notice, setNotice] = useState("");
  const prefilled = useRef(false);

  useEffect(() => {
    if (!account || prefilled.current) return;
    prefilled.current = true;
    setBalanceInput(String(account.balance));
  }, [account]);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const raw = balanceInput.trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0) {
      setFieldError("请输入大于等于 0 的实际现金余额");
      setNotice("");
      return;
    }
    setSaving(true);
    setFieldError("");
    setNotice("");
    try {
      const next = await api.calibrateCashAccount({ balance: value });
      setAccount(next);
      setBalanceInput(String(next.balance));
      setNotice("现金余额已校准");
    } catch (cause) {
      setFieldError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <PageHeader
      eyebrow="CASH"
      title="现金账户"
      subtitle="用于定投扣款的现金余额。定投执行时自动减少，撤销或重置定投后自动退回；只提供定期校准，不逐笔登记现金流水。"
    />
  );

  if (loading && !account) {
    return <div className="page">{header}<div className="panel loading-panel"><span className="spinner" aria-hidden="true" />正在读取现金账户…</div></div>;
  }
  if (error && !account) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel"><div className="error-note">现金账户加载失败：{error}</div></div>
      </div>
    );
  }
  if (!account) return <div className="page">{header}</div>;

  return (
    <div className="page">
      {header}
      {error && <div className="notice-banner error" role="alert"><span>现金账户刷新失败：{error}</span></div>}
      <div className="two-col">
        <section className="panel cash-balance-panel">
          <div className="panel-head">
            <div><h3>可用现金</h3><span className="muted">定投计划自动扣款</span></div>
          </div>
          <div className="cash-balance-value">
            <span>当前余额</span>
            <strong className={account.balance < 0 ? "is-negative" : ""}>{formatMoney(account.balance)}</strong>
          </div>
          <div className="cash-meta-grid">
            <div><span>上次校准</span><strong>{account.calibratedAt ? formatDateTime(account.calibratedAt) : "尚未校准"}</strong></div>
            <div><span>最近变动</span><strong>{account.updatedAt ? formatDateTime(account.updatedAt) : "—"}</strong></div>
          </div>
          <p className="field-hint">定投计划执行时自动减少，撤销或重置定投后自动退回；手动买入、卖出和期初持仓不会改变这个余额。</p>
          {account.balance < 0 && <div className="notice-banner error" role="alert"><span>当前余额为负，请按实际可用现金校准。</span></div>}
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><h3>校准余额</h3><span className="muted">只更新现金余额，不改动基金和定投历史</span></div>
          </div>
          <form className="cash-calibrate-form" onSubmit={(event) => void submit(event)} noValidate>
            <div className="field">
              <label htmlFor="cash-calibrate-balance">实际可用现金</label>
              <input
                id="cash-calibrate-balance"
                value={balanceInput}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={Boolean(fieldError)}
                onChange={(event) => { setBalanceInput(event.target.value); setFieldError(""); setNotice(""); }}
              />
              {fieldError ? <div className="field-error" role="alert">{fieldError}</div> : <small>核对银行、支付宝或券商账户后的现金余额；只填余额，不填基金市值。</small>}
            </div>
            <button type="submit" className="btn primary" disabled={saving}>{saving ? "保存中…" : "校准余额"}</button>
            {notice && <div className="ok-note" role="status">{notice}</div>}
          </form>
          <p className="field-hint">这里不登记逐笔现金流水，也不要求把现金变动与基金定投做匹配。定投扣款由系统自动处理，定期校准实际余额即可。</p>
        </section>
      </div>
    </div>
  );
}
