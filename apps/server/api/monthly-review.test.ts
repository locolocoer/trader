import { describe, expect, it } from "vitest";
import { buildFundMonthContributions, buildMonthCalendar, summarizeProfitMonths } from "@trader/shared/monthly";

describe("月度收益与收益日历", () => {
  it("按账户日汇总月度收益，并找出最佳/最差单日", () => {
    const months = summarizeProfitMonths([
      { date: "2026-11-29", dailyProfit: 5 },
      { date: "2026-11-30", dailyProfit: -100 },
      { date: "2026-12-01", dailyProfit: 10 },
      { date: "2026-12-02", dailyProfit: null },
      { date: "2026-12-03", dailyProfit: -20 },
      { date: "2026-12-18", dailyProfit: 50 },
    ]);
    expect(months).toEqual([
      {
        month: "2026-11", totalProfit: -95, dayCount: 2,
        bestDay: { date: "2026-11-29", profit: 5 }, worstDay: { date: "2026-11-30", profit: -100 },
      },
      {
        month: "2026-12", totalProfit: 40, dayCount: 3,
        bestDay: { date: "2026-12-18", profit: 50 }, worstDay: { date: "2026-12-03", profit: -20 },
      },
    ]);
  });

  it("月历按周一对齐，并区分无记录日期和收益额为空", () => {
    const cells = buildMonthCalendar("2026-12", [
      { date: "2026-12-01", dailyProfit: 10 },
      { date: "2026-12-02", dailyProfit: null },
      { date: "2026-12-03", dailyProfit: -20 },
    ]);
    expect(cells).toHaveLength(35);
    expect(cells[0]).toBeNull();
    expect(cells[1]).toMatchObject({ date: "2026-12-01", day: 1, dailyProfit: 10, hasData: true });
    expect(cells[2]).toMatchObject({ date: "2026-12-02", dailyProfit: null, hasData: true });
    expect(cells[3]).toMatchObject({ date: "2026-12-03", dailyProfit: -20, hasData: true });
    expect(cells[4]).toMatchObject({ date: "2026-12-04", dailyProfit: null, hasData: false });
    expect(cells[31]).toMatchObject({ date: "2026-12-31", day: 31 });
    expect(buildMonthCalendar("not-a-month", [])).toEqual([]);
  });

  it("按基金拆分本月贡献，并按贡献从高到低排序", () => {
    const contributions = buildFundMonthContributions(
      {
        A: { points: [{ date: "2026-12-01", dailyProfit: 10 }, { date: "2026-12-03", dailyProfit: -20 }] },
        B: { points: [{ date: "2026-12-01", dailyProfit: 5 }] },
        C: { points: [{ date: "2026-11-30", dailyProfit: 99 }] },
      },
      [{ code: "A", name: "基金A" }, { code: "B", name: "基金B" }],
      "2026-12",
    );
    expect(contributions).toEqual([
      { code: "B", name: "基金B", profit: 5, dayCount: 1 },
      { code: "A", name: "基金A", profit: -10, dayCount: 2 },
    ]);
  });
});
