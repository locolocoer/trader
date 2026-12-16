import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QUANT_ASSETS, type QuantHistory, type QuantTrackId, type QuantValues } from "@trader/shared/contracts/quant-paper";
import {
  advanceDualQuantPaper,
  buildDualQuantWeights,
  createDualQuantPaperState,
  createQuantPaperState,
} from "./quant-paper-engine";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/dual-daily-parity.json", import.meta.url), "utf8")) as {
  dates: string[];
  close: QuantValues[];
  high: QuantValues[];
  low: QuantValues[];
  latestDate: string;
  latestWeights: Record<QuantTrackId, QuantValues>;
  tradeDate: string;
  tradeWeights: Record<QuantTrackId, QuantValues>;
  expectedTradeAccount: {
    nav: number;
    tracks: Record<QuantTrackId, { nav: number; cash: number; positions: QuantValues }>;
  };
};
const history: QuantHistory = {
  dates: fixture.dates,
  close: fixture.close,
  high: fixture.high,
  low: fixture.low,
  source: "revised-python-parity",
  fetchedAt: "2026-11-02T00:00:00Z",
};
// 夹具只覆盖 6 只资产：新增第 7 只 ETF 后，QUANT_ASSETS 已多于夹具，
// 断言列表必须以夹具实有的代码为准。
const codes = Object.keys(fixture.close[0]) as (keyof QuantValues)[];

function through(date: string): QuantHistory {
  const index = fixture.dates.indexOf(date);
  return {
    ...history,
    dates: history.dates.slice(0, index + 1),
    close: history.close.slice(0, index + 1),
    high: history.high.slice(0, index + 1),
    low: history.low.slice(0, index + 1),
  };
}

describe("双轨每日投入模拟盘", () => {
  it("m11与m02b在真实样本的两个日期均与新版Python权重一致", () => {
    const weights = buildDualQuantWeights(history);
    for (const [date, expected] of [[fixture.latestDate, fixture.latestWeights], [fixture.tradeDate, fixture.tradeWeights]] as const) {
      const index = fixture.dates.indexOf(date);
      for (const track of ["aShare", "us"] as const) {
        for (const code of codes) expect(weights[track][index][code]).toBeCloseTo(expected[track][code], 12);
      }
    }
  });

  it("两个模型均整体shift(1)，截断未来数据不改变当日信号", () => {
    const index = fixture.dates.indexOf(fixture.tradeDate);
    const full = buildDualQuantWeights(history);
    const truncated = buildDualQuantWeights(through(fixture.tradeDate));
    for (const track of ["aShare", "us"] as const) expect(truncated[track][index]).toEqual(full[track][index]);
  });

  it("首个真实基准日两轨各投入238元；无信号时不伪造建仓", () => {
    const now = new Date("2026-11-02T04:00:00Z");
    const { state, processed } = advanceDualQuantPaper(createDualQuantPaperState(now), history, now);
    expect(processed).toBe(1);
    expect(state.lastDate).toBe("2026-10-30");
    expect(state.endDate).toBe("2027-02-02");
    expect(state.totalInjected).toBe(476);
    expect(state.nav).toBe(476);
    expect(state.cash).toBe(476);
    expect(state.tracks.aShare.invested).toBe(238);
    expect(state.tracks.us.invested).toBe(238);
    expect(state.trades).toHaveLength(0);
    expect(state.navHistory[0].dailyPnl).toBe(0);
    expect(state.navHistory[0].unitNav).toBe(1);
  });

  it("有信号的首日建仓金额、成本、份额与Python双轨脚本一致", () => {
    const now = new Date("2026-09-02T08:00:00Z");
    const { state } = advanceDualQuantPaper(createDualQuantPaperState(now), through(fixture.tradeDate), now);
    expect(state.nav).toBeCloseTo(fixture.expectedTradeAccount.nav, 10);
    expect(state.tracks.aShare.nav).toBeCloseTo(fixture.expectedTradeAccount.tracks.aShare.nav, 10);
    expect(state.tracks.us.nav).toBeCloseTo(fixture.expectedTradeAccount.tracks.us.nav, 10);
    expect(state.tracks.us.cash).toBeCloseTo(fixture.expectedTradeAccount.tracks.us.cash, 10);
    expect(state.positions["513500"]).toBeCloseTo(fixture.expectedTradeAccount.tracks.us.positions["513500"], 10);
    expect(state.trades).toHaveLength(1);
    expect(state.trades[0].track).toBe("us");
    expect(state.navHistory[0].dailyPnl).toBeCloseTo(state.nav - 476, 10);
  });

  it("每日追加本金不计入投资收益，重复执行不重复入金或记账", () => {
    const initialNow = new Date("2026-11-02T04:00:00Z");
    const initial = advanceDualQuantPaper(createDualQuantPaperState(initialNow), history, initialNow).state;
    const last = history.dates.length - 1;
    const extended: QuantHistory = {
      ...history,
      dates: [...history.dates, "2026-11-02"],
      close: [...history.close, { ...history.close[last] }],
      high: [...history.high, { ...history.high[last] }],
      low: [...history.low, { ...history.low[last] }],
    };
    const nextNow = new Date("2026-11-02T08:00:00Z");
    const next = advanceDualQuantPaper(initial, extended, nextNow);
    expect(next.processed).toBe(1);
    expect(next.state.nav).toBeCloseTo(952, 10);
    expect(next.state.totalInjected).toBe(952);
    expect(next.state.navHistory.at(-1)?.dailyPnl).toBeCloseTo(0, 10);
    expect(next.state.navHistory.at(-1)?.dailyReturn).toBe(0);
    expect(next.state.navHistory.at(-1)?.unitNav).toBe(1);
    expect(advanceDualQuantPaper(next.state, extended, nextNow).processed).toBe(0);
    expect(next.state.tracks.aShare.cash + next.state.tracks.us.cash).toBeCloseTo(next.state.cash, 10);
  });

  it("跨日补记逐日注入，旧版账户只作为独立归档保存", () => {
    const initialNow = new Date("2026-11-02T04:00:00Z");
    const legacy = createQuantPaperState(new Date("2026-11-01T04:00:00Z"));
    const created = createDualQuantPaperState(initialNow, legacy);
    expect(created.legacyArchive).toEqual(legacy);
    expect(created.nav).toBe(0);
    expect(created.totalInjected).toBe(0);
    const last = history.dates.length - 1;
    const extended: QuantHistory = {
      ...history,
      dates: [...history.dates, "2026-11-02", "2026-11-03"],
      close: [...history.close, { ...history.close[last] }, { ...history.close[last] }],
      high: [...history.high, { ...history.high[last] }, { ...history.high[last] }],
      low: [...history.low, { ...history.low[last] }, { ...history.low[last] }],
    };
    const initial = advanceDualQuantPaper(created, history, initialNow).state;
    const { state, processed } = advanceDualQuantPaper(initial, extended, new Date("2026-11-03T08:00:00Z"));
    expect(processed).toBe(2);
    expect(state.totalInjected).toBe(476 * 3);
    expect(state.navHistory.map((point) => point.injected)).toEqual([476, 476, 476]);
    expect(state.legacyArchive).toEqual(legacy);
  });
});
