import { describe, expect, it } from "vitest";
import { mergeLatestUsDaily, parseCboeVolatilityHistory, parseTencentAllocationAssets, parseTencentCsi300DashboardQuote, parseTencentDividendIntraday, parseTencentDividendQuote, parseTencentQqqDaily, parseTencentUsDaily } from "./market";

const payload = (quoteTime: string) => ({
  data: {
    usQQQ: {
      day: [
        ["2026-10-30", "697.21", "690.49", "698.63", "683.45", "1"],
        ["2026-11-02", "695.32", "681.09", "699.43", "680.33", "2"],
      ],
      qt: { usQQQ: Array.from({ length: 31 }, (_, index) => index === 30 ? quoteTime : "") },
    },
  },
});

describe("QQQ 最新日线补全", () => {
  it("美股收盘后读取最新真实日线", () => {
    expect(parseTencentQqqDaily(payload("2026-11-02 16:00:02"))).toEqual({ date: "2026-11-02", value: 681.09 });
  });

  it("SPY按独立代码读取标普500参考日线，不错用QQQ数据", () => {
    const spyPayload = {
      data: {
        usSPY: {
          day: [["2026-11-04", "762.99", "766.81", "775.64", "762.64", "62126352"]],
          qt: { usSPY: Array.from({ length: 31 }, (_, index) => index === 30 ? "2026-11-04 16:00:01" : "") },
        },
      },
    };
    expect(parseTencentUsDaily(spyPayload, "sp500")).toEqual({ date: "2026-11-04", value: 766.81 });
    expect(parseTencentUsDaily(payload("2026-11-02 16:00:02"), "sp500")).toBeNull();
  });

  it("常规交易未收盘时不把盘中价格当作日线收盘", () => {
    expect(parseTencentQqqDaily(payload("2026-11-02 15:59:59"))).toBeNull();
    expect(parseTencentQqqDaily(payload("2026-11-01 16:00:00"))).toBeNull();
  });

  it("只追加比现有历史更新的交易日，旧响应不会覆盖新历史", () => {
    const history = [{ date: "2026-10-29", value: 715.34 }, { date: "2026-10-30", value: 690.49 }];
    const latest = { date: "2026-11-02", value: 681.09 };
    expect(mergeLatestUsDaily(history, latest)).toEqual([...history, latest]);
    expect(mergeLatestUsDaily([...history, latest], { date: "2026-10-30", value: 690.49 })).toEqual([...history, latest]);
    expect(mergeLatestUsDaily(history, null)).toBe(history);
  });
});

describe("主看板沪深300备用实时行情", () => {
  it("用腾讯真实最新价和昨收计算当日涨跌幅并保留行情时间", () => {
    const fields = Array.from({ length: 31 }, () => "");
    fields[3] = "4113.41";
    fields[4] = "4101.34";
    fields[30] = "20261105161412";
    const quote = parseTencentCsi300DashboardQuote(`v_sh000300="${fields.join("~")}";`);
    expect(quote).toMatchObject({
      label: "沪深300指数",
      price: 4113.41,
      quoteTime: "2026-11-05 16:14:12",
      source: "腾讯证券公开行情",
      stale: false,
    });
    expect(quote.changePercent).toBeCloseTo((4113.41 / 4101.34 - 1) * 100, 10);
  });

  it("债券和黄金ETF使用正确的腾讯昨收字段并独立计算", () => {
    const rows = [
      { symbol: "sh510300", price: "4.195", previousClose: "4.175" },
      { symbol: "sh518880", price: "8.420", previousClose: "8.229" },
      { symbol: "sh511010", price: "141.352", previousClose: "141.352" },
    ].map(({ symbol, price, previousClose }) => {
      const fields = Array.from({ length: 31 }, () => "");
      fields[3] = price;
      fields[4] = previousClose;
      fields[30] = "20261105161455";
      return `v_${symbol}="${fields.join("~")}";`;
    });
    const quotes = parseTencentAllocationAssets(rows.join("\n"));
    expect(quotes.map((quote) => quote.key)).toEqual(["csi300", "gold", "bond"]);
    expect(quotes[1].changePercent).toBeCloseTo((8.42 / 8.229 - 1) * 100, 10);
    expect(quotes[2].changePercent).toBe(0);
    expect(quotes.every((quote) => quote.source === "腾讯证券公开行情")).toBe(true);
  });

  it("缺少真实时间戳时拒绝生成报价", () => {
    const fields = Array.from({ length: 31 }, () => "");
    fields[3] = "4113.41";
    fields[4] = "4101.34";
    expect(() => parseTencentCsi300DashboardQuote(`v_sh000300="${fields.join("~")}";`)).toThrow("格式不完整");
  });
});

describe("南方515450红利低波行情", () => {
  it("按真实最新价与昨收计算当日涨跌幅", () => {
    const fields = Array.from({ length: 31 }, () => "");
    fields[3] = "1.491";
    fields[4] = "1.461";
    fields[30] = "20261116161455";
    const quote = parseTencentDividendQuote(`v_sh515450="${fields.join("~")}";`);
    expect(quote).toMatchObject({ label: "南方515450", price: 1.491, quoteTime: "2026-11-16 16:14:55" });
    expect(quote.changePercent).toBeCloseTo((1.491 / 1.461 - 1) * 100, 10);
  });

  it("分钟行情核验日期并剔除午休与15点后数据", () => {
    const payload = {
      code: 0,
      data: { sh515450: { data: { date: "20261116", data: [
        "0930 1.460 8440 1232240.00",
        "1130 1.470 1 1",
        "1200 1.471 1 1",
        "1300 1.472 1 1",
        "1500 1.491 1 1",
        "1530 1.491 1 1",
      ] } } },
    };
    expect(parseTencentDividendIntraday(payload, "2026-11-16").map((point) => point.date)).toEqual([
      "2026-11-16T09:30:00+08:00",
      "2026-11-16T11:30:00+08:00",
      "2026-11-16T13:00:00+08:00",
      "2026-11-16T15:00:00+08:00",
    ]);
    expect(() => parseTencentDividendIntraday(payload, "2026-11-17")).toThrow("日期");
  });
});

describe("CBOE波动率历史日线", () => {
  it("分别解析VIX和VXN官方收盘记录并按日期排序", () => {
    const vix = parseCboeVolatilityHistory("DATE,OPEN,HIGH,LOW,CLOSE\n01/03/1990,18.19,18.19,18.19,18.19\n01/02/1990,17.24,17.24,17.24,17.24", "vix");
    const vxn = parseCboeVolatilityHistory("DATE,OPEN,HIGH,LOW,CLOSE\n11/20/2026,38.31,48.74,35.58,45.25", "vxn");
    expect(vix).toEqual([
      { date: "1990-01-02", value: 17.24 },
      { date: "1990-01-03", value: 18.19 },
    ]);
    expect(vxn).toEqual([{ date: "2026-11-20", value: 45.25 }]);
  });

  it("拒绝把非官方CSV响应当成历史曲线", () => {
    expect(() => parseCboeVolatilityHistory("<html> unavailable </html>", "vix")).toThrow("格式");
    expect(() => parseCboeVolatilityHistory("DATE,OPEN,HIGH,LOW,CLOSE\n11/20/2026,1,1,1,N/A", "vxn")).toThrow("无效");
  });
});
