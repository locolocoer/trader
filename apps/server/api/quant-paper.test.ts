import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QUANT_ASSETS, type QuantHistory, type QuantValues } from "@trader/shared/contracts/quant-paper";
import {
  advanceQuantPaper,
  buildRiskParityWeights,
  createQuantPaperState,
  isQuantRebalanceDay,
} from "./quant-paper-engine";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/m08-parity.json", import.meta.url), "utf8")) as {
  dates: string[];
  close: QuantValues[];
  expectedDate: string;
  expected: QuantValues;
};
const history: QuantHistory = { dates: fixture.dates, close: fixture.close, high: fixture.close, low: fixture.close, source: "parity", fetchedAt: "2026-11-01T00:00:00Z" };
const now = new Date("2026-11-01T04:00:00Z");
// 夹具只覆盖 6 只资产：新增第 7 只 ETF 后，QUANT_ASSETS 已多于夹具，
// 断言列表必须以夹具实有的代码为准。
const codes = Object.keys(fixture.close[0]) as (keyof QuantValues)[];

describe("m08风险平价模拟盘", () => {
  it("权重与上传Python模型在真实前复权样本上保持一致", () => {
    const weights = buildRiskParityWeights(history);
    const actual = weights[fixture.dates.indexOf(fixture.expectedDate)];
    for (const code of codes) expect(actual[code]).toBeCloseTo(fixture.expected[code], 12);
    expect(Object.values(actual).reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(1);
  });

  it("整体shift(1)，截断未来数据不改变当日权重", () => {
    const index = fixture.dates.indexOf("2026-10-29");
    const full = buildRiskParityWeights(history)[index];
    const truncated = buildRiskParityWeights({ dates: fixture.dates.slice(0, index + 1), close: fixture.close.slice(0, index + 1) })[index];
    expect(truncated).toEqual(full);
  });

  it("50万元首次建仓与原100万元脚本结果严格成比例", () => {
    const initial = createQuantPaperState(now);
    const { state, processed } = advanceQuantPaper(initial, history, now);
    expect(processed).toBe(1);
    expect(state.lastDate).toBe("2026-10-30");
    expect(state.lastRebalance).toBe("2026-10-30");
    expect(state.nav).toBeCloseTo(499_724.7072871002, 8);
    expect(state.cash).toBeCloseTo(155_798.2813566305, 8);
    expect(state.navHistory).toHaveLength(1);
    expect(state.trades).toHaveLength(6);
    expect(state.positions["510300"]).toBeCloseTo(17_492.305543907063, 8);
  });

  it("最新交易日不会仅因没有未来价格就被误判为月末", () => {
    expect(isQuantRebalanceDay(["2026-11-26", "2026-11-27"], 1)).toBe(false);
    expect(isQuantRebalanceDay(["2026-11-27", "2026-11-30"], 1)).toBe(true);
    expect(isQuantRebalanceDay(["2026-10-29", "2026-10-30"], 1)).toBe(true);
  });

  it("非调仓日只估值，权重随价格漂移且不产生交易", () => {
    const initial = advanceQuantPaper(createQuantPaperState(now), history, now).state;
    const extended: QuantHistory = {
      ...history,
      dates: [...history.dates, "2026-11-02"],
      close: [...history.close, { ...history.close.at(-1)! }],
    };
    const { state, processed } = advanceQuantPaper(initial, extended, new Date("2026-11-02T08:00:00Z"));
    expect(processed).toBe(1);
    expect(state.positions).toEqual(initial.positions);
    expect(state.trades).toHaveLength(initial.trades.length);
    expect(state.navHistory.at(-1)?.rebalanced).toBe(false);
    expect(state.nav).toBeCloseTo(initial.nav, 10);
  });

  it("重复执行不重复记账，补记多个交易日不遗漏", () => {
    const initial = advanceQuantPaper(createQuantPaperState(now), history, now).state;
    const unchanged = advanceQuantPaper(initial, history, now);
    expect(unchanged.processed).toBe(0);
    expect(unchanged.state.navHistory).toHaveLength(1);
    const extended: QuantHistory = {
      ...history,
      dates: [...history.dates, "2026-11-02", "2026-11-03"],
      close: [...history.close, { ...history.close.at(-1)! }, { ...history.close.at(-1)! }],
    };
    const caughtUp = advanceQuantPaper(initial, extended, new Date("2026-11-03T08:00:00Z"));
    expect(caughtUp.processed).toBe(2);
    expect(caughtUp.state.navHistory.map((point) => point.date)).toEqual(["2026-10-30", "2026-11-02", "2026-11-03"]);
    expect(advanceQuantPaper(caughtUp.state, extended, new Date("2026-11-03T09:00:00Z")).processed).toBe(0);
  });
});
