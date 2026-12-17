import { describe, expect, it } from "vitest";
import { filterUsIntradayRegularSession, parseEastmoneyUsIntraday } from "./market";

describe("美股日内固定交易时段", () => {
  it("只保留最新常规时段的 09:30–16:00 ET 数据", () => {
    const points = [
      { date: "2026-12-16T14:30:00.000Z", value: 100 },
      { date: "2026-12-16T21:00:00.000Z", value: 101 },
      { date: "2026-12-16T21:30:00.000Z", value: 102 },
      { date: "2026-12-17T13:00:00.000Z", value: 103 },
      { date: "2026-12-17T14:30:00.000Z", value: 104 },
      { date: "2026-12-17T15:00:00.000Z", value: 105 },
      { date: "2026-12-17T21:00:00.000Z", value: 106 },
      { date: "2026-12-17T21:30:00.000Z", value: 107 },
    ];
    expect(filterUsIntradayRegularSession(points)).toEqual([
      { date: "2026-12-17T14:30:00.000Z", value: 104 },
      { date: "2026-12-17T15:00:00.000Z", value: 105 },
      { date: "2026-12-17T21:00:00.000Z", value: 106 },
    ]);
  });

  it("解析东方财富美股分时并转换为 UTC", () => {
    const parsed = parseEastmoneyUsIntraday({
      data: {
        preClose: 638.94,
        trends: [
          "2026-12-17 22:30,650.732,651.050,651.140,650.720,1,2,3",
          "2026-12-17 22:31,651.050,651.200,651.300,651.000,1,2,3",
        ],
      },
    });
    expect(parsed.previousClose).toBe(638.94);
    expect(parsed.points).toEqual([
      { date: "2026-12-17T14:30:00.000Z", value: 651.05 },
      { date: "2026-12-17T14:31:00.000Z", value: 651.2 },
    ]);
  });
});
