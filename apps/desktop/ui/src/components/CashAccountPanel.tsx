import { useState, type FormEvent, type JSX } from "react";
import { FUND_ALLOCATION_META } from "@trader/shared/contracts/fund";
import type { CashAccount } from "@trader/shared/contracts/cash";
import { formatDateTime, formatMoney } from "../format";
import { useTraderApi } from "../context";

export function CashAccountPanel({ account, onChanged }: {
  account: CashAccount;
  onChanged: (account: CashAccount) => void;
}): JSX.Element {
  const api = useTraderApi();
  const [balanceInput, setBalanceInput] = useState(String(account.balance));
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [notice, setNotice] = useState("");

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
      onChanged(next);
      setBalanceInput(String(next.balance));
      setNotice("现金余额已校准");
    } catch (cause) {
      setFieldError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="cash-detail">
      <div className="detail-head">
        <div className="detail-identity">
          <span className="detail-dot" style={{ background: FUND_ALLOCATION_META.cash.color }} />
          <div>
            <h2>现金账户</h2>
            <span>用于定投扣款 · 只做定期校准</span>
          </div>
        </div>
      </div>

      <div className="cash-detail-grid">
        <section className="cash-detail-section">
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

        <section className="cash-detail-section">
          <h3>校准余额</h3>
          <p className="field-hint">只更新余额，不改动基金、定投计划或历史交易。</p>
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
        </section>
      </div>

      <p className="field-hint">这里不登记逐笔现金流水，也不要求把现金变动与基金定投做匹配；定投扣款由系统自动处理。</p>
    </div>
  );
}
