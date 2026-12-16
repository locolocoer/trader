import { useMemo, useState } from "react";
import { Activity, AlertTriangle, Archive, Download, FlaskConical, RefreshCw, ShieldCheck } from "lucide-react";
import { Area, AreaChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { trpc } from "@/providers/trpc";
import { QUANT_ASSETS, type QuantAssetCode, type QuantTrackId } from "@trader/shared/contracts/quant-paper";

const numberFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (value: number) => `¥${numberFormat.format(value)}`;
const signedMoney = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}¥${numberFormat.format(Math.abs(value))}`;
const percent = (value: number, signed = true) => `${signed && value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value * 100).toFixed(2)}%`;
const shortDate = (date: string) => date.slice(5).replace("-", "/");
const pnlClass = (value: number) => value > 0 ? "positive" : value < 0 ? "negative" : "";
const tooltipStyle = { background: "#0c1220", border: "1px solid #2a3b5c", borderRadius: 6, color: "#fff" };
const DAILY_PER_MODEL = 475;
const trackName = (track: QuantTrackId) => track === "aShare" ? "A股轨" : "美股轨";

export default function QuantPaperPanel({ isAuthenticated: _isAuthenticated }: { isAuthenticated: boolean }) {
  const utils = trpc.useUtils();
  const query = trpc.quantPaper.dashboard.useQuery(undefined, {
    refetchInterval: 300_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const refresh = trpc.quantPaper.refresh.useMutation({
    onSuccess: (data) => utils.quantPaper.dashboard.setData(undefined, data),
  });
  const [selectedCode, setSelectedCode] = useState<QuantAssetCode>("510300");
  const data = query.data;
  const selectedSeries = data?.market.series[selectedCode] ?? [];
  const selectedAsset = QUANT_ASSETS.find((asset) => asset.code === selectedCode)!;
  const selectedLatest = selectedSeries.at(-1);
  const selectedPrevious = selectedSeries.at(-2);
  const selectedReturn = selectedLatest && selectedPrevious ? selectedLatest.value / selectedPrevious.value - 1 : 0;
  const chartNav = useMemo(() => data?.navHistory.map((point) => ({ ...point, drawdownPct: point.drawdown * 100 })) ?? [], [data]);
  const modelCount = data?.tracks.length || 1;
  const perModelInvested = (data?.account.totalInjected ?? 0) / modelCount;
  const ranked = [...(data?.tracks ?? [])].sort((a, b) => b.totalReturn - a.totalReturn);
  const leader = ranked[0];
  const laggard = ranked.at(-1);
  // 等额资金下的收益率对比：每条线 = 该模型净值 ÷ 同期该模型累计投入 - 1
  const modelReturnSeries = useMemo(() => {
    if (!data) return [];
    return data.navHistory.map((point) => {
      // 分母是「该模型到这一天为止的累计投入」，不是当日注入
      const investedPerModel = point.invested / (data.tracks.length || 1);
      const row: Record<string, number | string> = { date: point.date };
      for (const track of data.tracks) {
        const nav = (point.trackNav as Record<string, number> | undefined)?.[track.id];
        if (typeof nav === "number" && investedPerModel > 0) row[track.id] = (nav / investedPerModel - 1) * 100;
      }
      return row;
    });
  }, [data]);
  const MODEL_COLORS = ["#5eead4", "#60a5fa", "#f472b6", "#fbbf24", "#a78bfa", "#34d399", "#fb923c", "#38bdf8", "#e879f9", "#facc15", "#4ade80", "#f87171", "#94a3b8", "#c084fc"];

  const exportAccount = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `双轨每日定投模拟盘-${data.account.lastDate ?? data.account.initDate}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  if (query.isLoading) return <div className="paper-loading"><Activity size={26} /><strong>正在建立双轨每日投入模拟账户</strong><p>读取6只ETF真实前复权日线、最高价与最低价，并核对最近已完成交易日。</p></div>;
  if (query.isError) {
    return <div className="paper-loading paper-error"><AlertTriangle size={26} /><strong>模拟盘暂时无法连接</strong><p>{query.error.message}</p><button type="button" className="secondary-action" onClick={() => query.refetch()}>重新连接</button></div>;
  }
  if (!data) return null;

  const { account } = data;
  return <div className="quant-paper-panel" role="tabpanel">
    <section className="paper-command">
      <div className="paper-command-main">
        <span className="section-label">PAPER DUAL / VALUATION + DONCHIAN · DAILY DCA</span>
        <div className="paper-title-line"><h2>多模型每日定投模拟盘</h2><span className="paper-live-badge"><i />{account.status === "active" ? "运行中" : "已结束"}</span></div>
        <p>每个模型每日最多投入{DAILY_PER_MODEL}元（14 个模型合计 6,650 元），各模型现金与持仓独立；不连接券商、不触发真实交易。</p>
      </div>
      <div className="paper-command-actions">
        <button type="button" className="secondary-action" disabled={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw size={15} className={refresh.isPending ? "spinning" : ""} />{refresh.isPending ? "正在日结" : "刷新并补记"}</button>
        <button type="button" className="icon-button" onClick={exportAccount} title="导出模拟账户完整记录" aria-label="导出模拟账户完整记录"><Download size={16} /></button>
      </div>
    </section>
    {refresh.isError && <div className="error-banner" role="alert"><AlertTriangle size={17} /><span>刷新失败：{refresh.error.message}。已保存的模拟记录未改变。</span><button onClick={() => refresh.mutate()}>重试</button></div>}
    {data.archive && <details className="paper-archive"><summary><span><Archive size={15} />旧版50万元月末策略已独立归档</span><small>未并入当前净值</small></summary><div><span>{data.archive.strategyName}</span><span>归档净值 {money(data.archive.nav)}</span><span>累计收益 {signedMoney(data.archive.totalPnl)}</span><span>{data.archive.nDays}个交易日 · 截至{data.archive.lastDate ?? "未运行"}</span></div></details>}

    <section className="paper-account-hero">
      <div className="paper-equity"><span>单模型累计投入</span><strong>{money(perModelInvested)}</strong><small>{modelCount} 套模型资金节奏完全相同 · 截至 {account.lastDate ?? "等待首个交易日"} 实际收盘</small></div>
      <div className="paper-run-status">
        <div><span>观察窗口</span><strong>{account.initDate} — {account.endDate}</strong></div>
        <div className="paper-progress"><i style={{ width: `${Math.min(100, account.nDays / 60 * 100)}%` }} /></div>
        <small>已完成 {account.nDays} 个交易日 / 约60个 · 后续仅在真实收盘后生成</small>
      </div>
    </section>

    <div className="paper-metrics">
      <div><span>单模型累计投入</span><strong>{money(perModelInvested)}</strong><small>每模型每日 {money(account.dailyAmount)}</small></div>
      <div><span>领先模型</span><strong className={pnlClass(leader?.totalReturn ?? 0)}>{percent(leader?.totalReturn ?? 0)}</strong><small>{leader?.name ?? "—"}</small></div>
      <div><span>落后模型</span><strong className={pnlClass(laggard?.totalReturn ?? 0)}>{percent(laggard?.totalReturn ?? 0)}</strong><small>{laggard?.name ?? "—"}</small></div>
      <div><span>参与比较的模型</span><strong>{modelCount} 个</strong><small>同一行情、同一资金节奏</small></div>
      <div><span>单位净值回撤</span><strong className="negative">{percent(account.maxDrawdown)}</strong><small>剔除追加本金影响</small></div>
      <div><span>下次检查</span><strong className="paper-next-rebalance">{account.nextRebalance}</strong><small>最近调仓 {account.lastRebalance ?? "尚未调仓"}</small></div>
    </div>

    <div className="paper-track-grid">
      {data.tracks.map((track) => {
        // 卡片曲线画收益率：该模型净值 ÷ 同期该模型累计投入 - 1
        const returnSeries = data.navHistory.map((point) => {
          const nav = (point.trackNav as Record<string, number> | undefined)?.[track.id];
          const investedPerModel = point.invested / (data.tracks.length || 1);
          return {
            date: point.date,
            ret: typeof nav === "number" && investedPerModel > 0 ? (nav / investedPerModel - 1) * 100 : null,
          };
        });
        const trackTrades = data.trades.filter((trade) => trade.track === track.id).slice(0, 40);
        return <section className={`paper-track-card paper-track-${track.id}`} key={track.id}>
          <div className="paper-track-heading"><div><span>{track.model}</span><h3>{track.name}</h3><small>{track.modelFile}</small></div><strong>{money(track.nav)}</strong></div>
          <div className="paper-track-metrics"><div><span>累计投入</span><strong>{money(track.invested)}</strong></div><div><span>投资收益</span><strong className={pnlClass(track.totalPnl)}>{signedMoney(track.totalPnl)}</strong><small>{percent(track.totalReturn)}</small></div><div><span>现金 / 持仓</span><strong>{money(track.cash)}</strong><small>持仓 {money(track.marketValue)}</small></div></div>
          <div className="paper-chart" style={{ height: 132 }}>
            {returnSeries.length > 1
              ? <ResponsiveContainer width="100%" height="100%"><LineChart data={returnSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis domain={["auto", "auto"]} width={58} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <ReferenceLine y={0} stroke="var(--border-strong)" />
                  <Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(2)}%`, "该模型收益率"]} labelFormatter={(label) => `${label} · 实际收盘`} />
                  <Line type="monotone" dataKey="ret" stroke="var(--accent)" strokeWidth={1.8} dot={false} connectNulls isAnimationActive={false} />
                </LineChart></ResponsiveContainer>
              : <div className="paper-chart-empty">等待第二个已完成交易日，收益曲线在满两天后出现。</div>}
          </div>
          <details className="paper-track-trades">
            <summary>调仓明细（{trackTrades.length} 笔）</summary>
            {trackTrades.length === 0
              ? <p className="paper-track-trades-empty">该模型暂无调仓记录。</p>
              : <div className="paper-track-trade-list">
                  {trackTrades.map((trade) => <div className="paper-track-trade-row" key={trade.id}>
                    <span><strong>{trade.date}</strong><small>{(QUANT_ASSETS.find((asset) => asset.code === trade.code)?.name ?? "")} · {trade.code}</small></span>
                    <span className={trade.side === "buy" ? "positive" : "negative"}>{trade.side === "buy" ? "买入" : "卖出"}</span>
                    <span><strong>{money(trade.amount)}</strong><small>目标 {(trade.targetWeight * 100).toFixed(1)}%</small></span>
                  </div>)}
                </div>}
          </details>
        </section>;
      })}
    </div>

    <section className="paper-chart-section" style={{ marginBottom: 16 }}>
      <div className="paper-section-heading"><div><span>ALL MODELS / EQUAL CAPITAL</span><h3>全模型收益率对比（等额资金 · 单位 %）</h3></div><strong>{modelCount} 条曲线</strong></div>
      {modelReturnSeries.length > 1
        ? <div className="paper-chart" style={{ height: 320 }}><ResponsiveContainer width="100%" height="100%"><LineChart data={modelReturnSeries} margin={{ top: 16, right: 20, left: 0, bottom: 0 }}>
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} minTickGap={40} />
            <YAxis width={56} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
            <ReferenceLine y={0} stroke="var(--border-strong)" />
            <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [`${Number(value).toFixed(2)}%`, data.tracks.find((t) => t.id === name)?.name ?? String(name)]} labelFormatter={(label) => `${label} · 实际收盘`} />
            {data.tracks.map((track, index) => <Line key={track.id} type="monotone" dataKey={track.id} name={track.id} stroke={MODEL_COLORS[index % MODEL_COLORS.length]} strokeWidth={1.6} dot={false} connectNulls isAnimationActive={false} />)}
          </LineChart></ResponsiveContainer></div>
        : <div className="paper-chart-empty">收益曲线在满两个交易日后出现，届时 14 条曲线同图对比。</div>}
      <div className="chart-legend">{data.tracks.map((track, index) => <span key={track.id}><i style={{ background: MODEL_COLORS[index % MODEL_COLORS.length] }} />{track.name}</span>)}</div>
    </section>

    <div className="paper-chart-grid">
      <section className="paper-chart-section">
        <div className="paper-section-heading"><div><span>ACCOUNT EQUITY / CASH FLOW</span><h3>全模型合计资产与累计投入</h3></div><strong>{money(account.nav)}</strong></div>
        {chartNav.length ? <div className="paper-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartNav} margin={{ top: 14, right: 16, left: 0, bottom: 0 }}>
          <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} />
          <YAxis domain={["auto", "auto"]} width={66} tickFormatter={(value) => `¥${Number(value).toFixed(0)}`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [money(Number(value)), name === "nav" ? "总资产" : "累计投入"]} labelFormatter={(label) => `${label} · 实际收盘`} />
          <Line type="monotone" dataKey="nav" name="nav" stroke="var(--accent)" strokeWidth={2.2} dot={{ r: 3, fill: "var(--accent)", strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false} />
          <Line type="monotone" dataKey="invested" name="invested" stroke="var(--text-muted)" strokeWidth={1.4} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
        </LineChart></ResponsiveContainer></div> : <div className="paper-chart-empty">等待首个已完成交易日，不预填净值。</div>}
      </section>
      <section className="paper-chart-section">
        <div className="paper-section-heading"><div><span>UNIT NAV DRAWDOWN</span><h3>剔除入金后的账户回撤</h3></div><strong className="negative">{percent(account.maxDrawdown)}</strong></div>
        {chartNav.length ? <div className="paper-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartNav} margin={{ top: 14, right: 16, left: 0, bottom: 0 }}>
          <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} />
          <YAxis domain={["auto", 0]} width={54} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(2)}%`, "回撤"]} labelFormatter={(label) => `${label} · 实际收盘`} />
          <ReferenceLine y={0} stroke="var(--border-strong)" />
          <Area type="monotone" dataKey="drawdownPct" stroke="var(--danger)" fill="var(--danger)" fillOpacity={0.14} strokeWidth={1.8} isAnimationActive={false} />
        </AreaChart></ResponsiveContainer></div> : <div className="paper-chart-empty">暂无回撤记录。</div>}
      </section>
    </div>

    <section className="paper-positions-section">
      <div className="paper-section-heading"><div><span>POSITIONS / TRACK-LOCAL WEIGHTS</span><h3>6只ETF持仓与轨内目标权重</h3></div><small>模型份额保留小数，不代表券商整手可下单数量</small></div>
      <div className="paper-table-scroll"><div className="paper-position-table" role="table" aria-label="模拟盘持仓">
        <div className="paper-position-row paper-table-head" role="row"><span>轨道 / 标的</span><span>收盘价 / 日涨跌</span><span>模型份额</span><span>持仓市值</span><span>轨内当前 / 目标</span><span>浮动收益</span></div>
        {data.positions.map((position) => <div className="paper-position-row" role="row" key={position.code}>
          <span className="paper-asset-name"><strong>{position.name}</strong><small>{trackName(position.track)} · {position.code}</small></span>
          <span><strong>{position.price.toFixed(3)}</strong><small className={pnlClass(position.dayReturn ?? 0)}>{position.dayReturn === null ? "—" : percent(position.dayReturn)}</small></span>
          <span className="paper-number">{numberFormat.format(position.quantity)}</span>
          <span><strong>{money(position.marketValue)}</strong><small>成本 {money(position.costBasis)}</small></span>
          <span className="paper-weight"><strong>{percent(position.weight, false)}</strong><small>目标 {percent(position.targetWeight, false)}</small><i><b style={{ width: `${Math.min(100, position.weight * 100)}%` }} /></i></span>
          <span><strong className={pnlClass(position.unrealizedPnl)}>{signedMoney(position.unrealizedPnl)}</strong><small>{position.unrealizedReturn === null ? "—" : percent(position.unrealizedReturn)}</small></span>
        </div>)}
      </div></div>
    </section>

    <section className="paper-market-section">
      <div className="paper-section-heading"><div><span>ETF WATCH / 90 TRADING DAYS</span><h3>标的前复权日线看盘</h3></div><div className="paper-market-quote"><strong>{selectedLatest?.value.toFixed(3) ?? "—"}</strong><span className={pnlClass(selectedReturn)}>{percent(selectedReturn)}</span></div></div>
      <div className="paper-asset-tabs" role="tablist" aria-label="选择模拟盘ETF">{QUANT_ASSETS.map((asset) => <button type="button" role="tab" aria-selected={selectedCode === asset.code} className={selectedCode === asset.code ? "active" : ""} key={asset.code} onClick={() => setSelectedCode(asset.code)}><strong>{asset.name}</strong><small>{asset.code}</small></button>)}</div>
      <div className="paper-market-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={selectedSeries} margin={{ top: 16, right: 18, left: 0, bottom: 0 }}>
        <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={42} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} />
        <YAxis domain={["auto", "auto"]} width={52} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => [Number(value).toFixed(3), selectedAsset.name]} labelFormatter={(label) => `${label} · 前复权收盘`} />
        <Line type="monotone" dataKey="value" stroke="var(--positive)" strokeWidth={1.8} dot={false} isAnimationActive={false} />
      </LineChart></ResponsiveContainer></div>
      <div className="paper-market-footer"><span>{selectedAsset.name} · {selectedSeries.length}根真实日线</span><span>行情日期 {data.market.asOf} · 抓取 {new Date(data.market.fetchedAt).toLocaleString("zh-CN", { hour12: false })}</span></div>
    </section>

    <div className="paper-records-grid">
      <details className="secondary-disclosure paper-records" open={data.trades.length > 0 && data.trades.length <= 6}>
        <summary><span>模拟调仓明细</span><small>{data.trades.length}笔 · 成本 {money(data.trades.reduce((sum, trade) => sum + trade.cost, 0))}</small></summary>
        <div className="paper-table-scroll"><div className="paper-record-table" role="table" aria-label="模拟调仓明细">
          <div className="paper-record-row paper-table-head"><span>日期 / 轨道 / 标的</span><span>方向</span><span>数量 / 价格</span><span>金额 / 成本</span><span>轨内目标</span></div>
          {data.trades.map((trade) => { const asset = QUANT_ASSETS.find((item) => item.code === trade.code)!; return <div className="paper-record-row" key={trade.id}><span><strong>{trade.date}</strong><small>{trackName(trade.track)} · {asset.name} {trade.code}</small></span><span className={trade.side === "buy" ? "positive" : "negative"}>{trade.side === "buy" ? "买入" : "卖出"}</span><span><strong>{numberFormat.format(trade.quantity)}</strong><small>@ {trade.price.toFixed(3)}</small></span><span><strong>{money(trade.amount)}</strong><small>成本 {money(trade.cost)}</small></span><span>{percent(trade.targetWeight, false)}</span></div>; })}
          {!data.trades.length && <p className="panel-note">当前信号均为空仓或权重偏离未超过1%，每日投入先保留在各自现金池。</p>}
        </div></div>
      </details>
      <details className="secondary-disclosure paper-records">
        <summary><span>每日投入与估值记录</span><small>{account.nDays}个交易日</small></summary>
        <div className="paper-table-scroll"><div className="paper-record-table paper-daily-table" role="table" aria-label="模拟盘每日记录">
          <div className="paper-record-row paper-table-head"><span>日期</span><span>总资产 / 累计投入</span><span>投资收益</span><span>现金</span><span>事件</span></div>
          {[...data.navHistory].reverse().map((point) => <div className="paper-record-row" key={point.date}><span>{point.date}</span><span><strong>{money(point.nav)}</strong><small>投入 {money(point.invested)}</small></span><span className={pnlClass(point.dailyPnl)}>{signedMoney(point.dailyPnl)}<small>{percent(point.dailyReturn)}</small></span><span>{money(point.cash)}</span><span>入金 {money(point.injected)}{point.rebalanced ? ` · 调仓 ${money(point.cost)}` : " · 收盘估值"}</span></div>)}
          {!data.navHistory.length && <p className="panel-note">等待真实收盘数据。</p>}
        </div></div>
      </details>
    </div>

    <details className="secondary-disclosure paper-method">
      <summary><div><FlaskConical size={16} /><span>双轨模型、成本与运行口径</span></div><small>{data.model.file} · 每日投入已固化</small></summary>
      <div className="paper-method-grid">
        <div><span>A股轨</span><p>m11_valuation：756日窗口、最少378个有效观测，价格分位低于30%买入、高于70%卖出，中间延续原状态；入选标的等权，最终权重滞后一日。</p></div>
        <div><span>美股轨</span><p>m02b_donchian_chandelier：80日突破、30日下轨、14日ATR、1%风险预算、2倍ATR仓位折算、3倍吊灯止损和5日冷却；总仓位不超过100%，最终权重滞后一日。</p></div>
        <div><span>每日投入与成交</span><p>{data.model.execution}。单边佣金万3＋滑点万5；现金池不互相挪用，保留原模型的小数份额口径。</p></div>
        <div><span>收益与自动运行</span><p>每个模型每日最多 475 元（合计 6,650 元）都是新增本金，不计入投资收益；回撤按剔除入金后的单位净值计算。打开本页及服务端每6小时检查补记，同一交易日幂等；观察期到{account.endDate}，不生成未来业绩。</p></div>
      </div>
      <p className="paper-risk-note"><ShieldCheck size={15} />本模拟盘用于验证策略执行，不代表真实成交，也不构成收益承诺或实盘下单建议。价格分位只是估值代理，前复权价格、数据延迟和成本假设都会影响结果。</p>
    </details>
  </div>;
}
