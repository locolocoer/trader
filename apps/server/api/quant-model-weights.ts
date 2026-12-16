/**
 * quant-lab 14 个模型的 TypeScript 移植。
 *
 * 来源：C:\Users\14579\Desktop\DSH\quant-lab\scripts\models\m*.py
 * 每个 build 函数等价于对应 Python 的 build_weights，输出 T×N 的目标权重矩阵，
 * 已按 Python 的做法做了一日滞后（shift(1)），行内合计不超过 1（纯多头、不加杠杆）。
 *
 * 与 Python 的两处已知差异（不影响规则本身）：
 *  1. m06 配对交易在 Python 里给出多空双向权重；本模块保留符号，由引擎统一截断为多头。
 *  2. m10 的 GBDT 用固定种子的线性同余随机数做特征抽样，与 numpy 的 PCG64 序列不同，
 *     因此每棵树的特征子集与 Python 不完全一致。
 */
import { QUANT_ASSETS, type QuantAssetCode, type QuantHistory } from "@trader/shared/contracts/quant-paper";

export interface ModelInput {
  dates: string[];
  codes: QuantAssetCode[];
  close: number[][];
  high: number[][];
  low: number[][];
}

export type WeightMatrix = number[][];

const NaN_ = Number.NaN;

/* ------------------------------ 基础工具 ------------------------------ */

function pctChange(x: number[]): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  for (let i = 1; i < x.length; i += 1) {
    if (Number.isFinite(x[i]) && Number.isFinite(x[i - 1]) && x[i - 1] !== 0) out[i] = x[i] / x[i - 1] - 1;
  }
  return out;
}

function rollMean(x: number[], n: number): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < x.length; i += 1) {
    const v = x[i];
    if (Number.isFinite(v)) { sum += v; valid += 1; }
    if (i >= n) {
      const old = x[i - n];
      if (Number.isFinite(old)) { sum -= old; valid -= 1; }
    }
    if (i >= n - 1 && valid === n) out[i] = sum / n;
  }
  return out;
}

function rollStd(x: number[], n: number, ddof = 1): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  for (let i = n - 1; i < x.length; i += 1) {
    let sum = 0;
    let ok = true;
    for (let j = i - n + 1; j <= i; j += 1) {
      if (!Number.isFinite(x[j])) { ok = false; break; }
      sum += x[j];
    }
    if (!ok) continue;
    const mean = sum / n;
    let acc = 0;
    for (let j = i - n + 1; j <= i; j += 1) acc += (x[j] - mean) ** 2;
    out[i] = Math.sqrt(acc / (n - ddof));
  }
  return out;
}

function rollMax(x: number[], n: number): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  for (let i = n - 1; i < x.length; i += 1) {
    let m = -Infinity;
    let ok = true;
    for (let j = i - n + 1; j <= i; j += 1) {
      if (!Number.isFinite(x[j])) { ok = false; break; }
      if (x[j] > m) m = x[j];
    }
    if (ok) out[i] = m;
  }
  return out;
}

function rollMin(x: number[], n: number): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  for (let i = n - 1; i < x.length; i += 1) {
    let m = Infinity;
    let ok = true;
    for (let j = i - n + 1; j <= i; j += 1) {
      if (!Number.isFinite(x[j])) { ok = false; break; }
      if (x[j] < m) m = x[j];
    }
    if (ok) out[i] = m;
  }
  return out;
}

/** pandas rolling(n).rank(pct=True)：并列取平均名次。 */
function rollRankPct(x: number[], n: number, minPeriods = n): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  for (let i = 0; i < x.length; i += 1) {
    const start = Math.max(0, i - n + 1);
    const count = i - start + 1;
    if (count < minPeriods) continue;
    const cur = x[i];
    if (!Number.isFinite(cur)) continue;
    let less = 0;
    let equal = 0;
    let ok = true;
    for (let j = start; j <= i; j += 1) {
      if (!Number.isFinite(x[j])) { ok = false; break; }
      if (x[j] < cur) less += 1;
      else if (x[j] === cur) equal += 1;
    }
    if (ok) out[i] = (less + (equal + 1) / 2) / count;
  }
  return out;
}

function ewmSpan(x: number[], span: number): number[] {
  const alpha = 2 / (span + 1);
  const out = new Array<number>(x.length).fill(NaN_);
  let prev = NaN_;
  for (let i = 0; i < x.length; i += 1) {
    const v = x[i];
    if (!Number.isFinite(v)) { out[i] = prev; continue; }
    prev = Number.isFinite(prev) ? alpha * v + (1 - alpha) * prev : v;
    out[i] = prev;
  }
  return out;
}

/** 月末/周末的最后一个交易日。 */
function lastOfPeriod(dates: string[], period: "M" | "W"): boolean[] {
  const key = (d: string) => period === "M" ? d.slice(0, 7) : weekKey(d);
  return dates.map((d, i) => i === dates.length - 1 || key(d) !== key(dates[i + 1]));
}

function weekKey(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const day = (t.getUTCDay() + 6) % 7; // 周一=0
  const monday = new Date(t.getTime() - day * 86400000);
  return monday.toISOString().slice(0, 10);
}

/** 矩阵按行求和。 */
function rowSum(row: number[]): number {
  return row.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
}

/** 行内合计超过 cap 时等比压缩（纯多头）。 */
function capRows(w: WeightMatrix, cap = 1): WeightMatrix {
  return w.map((row) => {
    const total = rowSum(row);
    return total > cap ? row.map((v) => v / total) : row;
  });
}

/** 前推填充（用于状态机保持）。 */
function ffill(x: number[]): number[] {
  const out = new Array<number>(x.length).fill(NaN_);
  let prev = NaN_;
  for (let i = 0; i < x.length; i += 1) {
    if (Number.isFinite(x[i])) prev = x[i];
    out[i] = prev;
  }
  return out;
}

function shift1(w: WeightMatrix, t: number): WeightMatrix {
  const out: WeightMatrix = [];
  for (let i = 0; i < t; i += 1) {
    out.push(Array.from({ length: w[i].length }, (_, j) => {
      const v = i > 0 ? w[i - 1][j] : NaN_;
      return Number.isFinite(v) ? v : 0;
    }));
  }
  return out;
}

function zeros(t: number, n: number): WeightMatrix {
  return Array.from({ length: t }, () => new Array<number>(n).fill(0));
}

function column(input: ModelInput, j: number, field: "close" | "high" | "low"): number[] {
  return input[field].map((row) => row[j]);
}

function atrSeries(input: ModelInput, j: number, n: number): number[] {
  const close = column(input, j, "close");
  const high = column(input, j, "high");
  const low = column(input, j, "low");
  const tr = new Array<number>(close.length).fill(NaN_);
  for (let i = 1; i < close.length; i += 1) {
    tr[i] = Math.max(
      high[i] - low[i],
      Math.abs(high[i] - close[i - 1]),
      Math.abs(low[i] - close[i - 1]),
    );
  }
  return rollMean(tr, n);
}

/* ------------------------------ 各模型实现 ------------------------------ */

/** 01 双均线趋势：MA20>MA60 且价在 MA60 上 → 等权持有。 */
function buildM01(input: ModelInput, fast = 20, slow = 60): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const raw = zeros(t, n);
  for (let j = 0; j < n; j += 1) {
    const close = column(input, j, "close");
    const mf = rollMean(close, fast);
    const ms = rollMean(close, slow);
    for (let i = 0; i < t; i += 1) {
      raw[i][j] = Number.isFinite(mf[i]) && Number.isFinite(ms[i]) && mf[i] > ms[i] && close[i] > ms[i] ? 1 : 0;
    }
  }
  for (let i = 0; i < t; i += 1) {
    const s = rowSum(raw[i]);
    if (s > 0) for (let j = 0; j < n; j += 1) raw[i][j] /= s;
  }
  return shift1(raw, t);
}

/** 02 唐奇安突破 + ATR 仓位（海龟原版）。 */
function buildM02(input: ModelInput, entry = 80, exitN = 30, atrN = 14, risk = 0.01, atrStop = 2): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const raw = zeros(t, n);
  for (let j = 0; j < n; j += 1) {
    const close = column(input, j, "close");
    const high = column(input, j, "high");
    const low = column(input, j, "low");
    const upper = rollMax(high, entry);
    const lower = rollMin(low, exitN);
    const atr = atrSeries(input, j, atrN);
    const state = new Array<number>(t).fill(NaN_);
    for (let i = 0; i < t; i += 1) {
      if (Number.isFinite(upper[i - 1]) && close[i] > upper[i - 1]) state[i] = 1;
      if (Number.isFinite(lower[i - 1]) && close[i] < lower[i - 1]) state[i] = 0;
    }
    const filled = ffill(state).map((v) => Number.isFinite(v) ? v : 0);
    for (let i = 0; i < t; i += 1) {
      if (!filled[i]) continue;
      const a = atr[i];
      if (!Number.isFinite(a) || a <= 0) continue;
      raw[i][j] = Math.min((risk * close[i]) / (a * atrStop), 1);
    }
  }
  return shift1(capRows(raw), t);
}

/** 02b 唐奇安 + 吊灯止损（与站点既有实现同规则）。 */
function buildM02b(input: ModelInput, entry = 80, exitN = 30, atrN = 14, risk = 0.01, atrStop = 2, chandelier = 3, cooldown = 5): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const raw = zeros(t, n);
  for (let j = 0; j < n; j += 1) {
    const close = column(input, j, "close");
    const high = column(input, j, "high");
    const low = column(input, j, "low");
    const upper = rollMax(high, entry);
    const lower = rollMin(low, exitN);
    const atr = atrSeries(input, j, atrN);
    let holding = false;
    let peak = NaN_;
    let cool = 0;
    let unit = 0;
    for (let i = 1; i < t; i += 1) {
      if (cool > 0) cool -= 1;
      const price = close[i];
      const a = atr[i];
      if (!Number.isFinite(price) || !Number.isFinite(a) || a <= 0) {
        raw[i][j] = holding ? unit : 0;
        continue;
      }
      if (holding) {
        peak = Number.isFinite(peak) ? Math.max(peak, high[i]) : high[i];
        const line = peak - chandelier * a;
        const hitChannel = Number.isFinite(lower[i - 1]) && price < lower[i - 1];
        if (hitChannel || price < line) {
          holding = false;
          peak = NaN_;
          cool = cooldown;
          unit = 0;
          raw[i][j] = 0;
        } else {
          unit = Math.min((risk * price) / (a * atrStop), 1);
          raw[i][j] = unit;
        }
      } else if (cool === 0 && Number.isFinite(upper[i - 1]) && price > upper[i - 1]) {
        holding = true;
        peak = high[i];
        unit = Math.min((risk * price) / (a * atrStop), 1);
        raw[i][j] = unit;
      }
    }
  }
  return shift1(capRows(raw), t);
}

/** 03 时序动量 + 波动率目标。 */
function buildM03(input: ModelInput, lookback = 252, volLb = 63, volTarget = 0.15): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const raw = zeros(t, n);
  for (let j = 0; j < n; j += 1) {
    const close = column(input, j, "close");
    const ret = pctChange(close);
    const vol = rollStd(ret, volLb).map((v) => v * Math.sqrt(252));
    for (let i = 0; i < t; i += 1) {
      const base = i - lookback;
      if (base < 0 || !Number.isFinite(close[base]) || !Number.isFinite(vol[i]) || vol[i] <= 0) continue;
      const mom = close[i] / close[base] - 1;
      if (mom <= 0) continue;
      raw[i][j] = Math.min(volTarget / vol[i], 1);
    }
  }
  return shift1(capRows(raw), t);
}

/** 04 截面动量轮动（12-1，月末调仓，取前 K）。 */
function buildM04(input: ModelInput, lookback = 252, skip = 21, topK = 2, period: "M" | "W" = "M"): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const last = lastOfPeriod(input.dates, period);
  const out = zeros(t, n);
  let current = new Array<number>(n).fill(0);
  for (let i = 0; i < t; i += 1) {
    if (last[i]) {
      const mom = input.codes.map((_, j) => {
        const close = column(input, j, "close");
        const a = i - skip;
        const b = i - lookback - skip;
        if (a < 0 || b < 0 || !Number.isFinite(close[a]) || !Number.isFinite(close[b]) || close[b] === 0) return NaN_;
        return close[a] / close[b] - 1;
      });
      const valid = mom.filter(Number.isFinite).length;
      if (valid >= topK) {
        const order = mom.map((v, j) => ({ v: Number.isFinite(v) ? v : -Infinity, j }))
          .sort((a, b) => b.v - a.v || a.j - b.j)
          .slice(0, topK);
        current = new Array<number>(n).fill(0);
        for (const pick of order) current[pick.j] = 1 / topK;
      } else {
        current = new Array<number>(n).fill(0);
      }
    }
    out[i] = [...current];
  }
  return shift1(out, t);
}

/** 05 布林带 Z-score 均值回归（三重出场）。 */
function buildM05(input: ModelInput, maN = 20, entryZ = -2, exitZ = 0, stopPct = 0.08, maxHold = 30): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const out = zeros(t, n);
  const holding = new Array<boolean>(n).fill(false);
  const entryPx = new Array<number>(n).fill(NaN_);
  const holdDays = new Array<number>(n).fill(0);
  const px = input.codes.map((_, j) => column(input, j, "close"));
  const zs = input.codes.map((_, j) => {
    const close = px[j];
    const ma = rollMean(close, maN);
    const sd = rollStd(close, maN);
    return close.map((v, i) => Number.isFinite(sd[i]) && sd[i] !== 0 ? (v - ma[i]) / sd[i] : NaN_);
  });
  for (let i = 0; i < t; i += 1) {
    let row = new Array<number>(n).fill(0);
    for (let j = 0; j < n; j += 1) {
      const p = px[j][i];
      const z = zs[j][i];
      if (!Number.isFinite(p)) continue;
      if (holding[j]) {
        holdDays[j] += 1;
        const since = Number.isFinite(entryPx[j]) ? p / entryPx[j] - 1 : 0;
        if ((Number.isFinite(z) && z >= exitZ) || since <= -stopPct || holdDays[j] >= maxHold) {
          holding[j] = false;
          row[j] = 0;
        } else {
          row[j] = 1;
        }
      } else if (Number.isFinite(z) && z <= entryZ) {
        holding[j] = true;
        entryPx[j] = p;
        holdDays[j] = 0;
        row[j] = 1;
      }
    }
    const s = rowSum(row);
    if (s > 0) row = row.map((v) => v / s);
    out[i] = row;
  }
  return shift1(out, t);
}

/** 06 协整配对交易（保留多空符号，引擎侧截断为多头）。 */
function buildM06(input: ModelInput, window = 120, entryZ = 2, exitZ = 0.5, pairs: [QuantAssetCode, QuantAssetCode][] = [["510300", "510500"], ["510050", "510300"], ["513100", "513500"]]): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const index = new Map(input.codes.map((c, j) => [c, j]));
  const w = zeros(t, n);
  const usable = pairs.filter(([a, b]) => index.has(a) && index.has(b));
  for (const [a, b] of usable) {
    const ja = index.get(a)!;
    const jb = index.get(b)!;
    const la = column(input, ja, "close").map((v) => Math.log(v));
    const lb = column(input, jb, "close").map((v) => Math.log(v));
    // 滚动 beta = cov(la-lb? ) ：Python 用 (la-lb).rolling.cov(lb) / lb.rolling.var()
    const diff = la.map((v, i) => v - lb[i]);
    const beta = new Array<number>(t).fill(NaN_);
    for (let i = window - 1; i < t; i += 1) {
      const start = i - window + 1;
      let ok = true;
      let md = 0, ml = 0;
      for (let k = start; k <= i; k += 1) {
        if (!Number.isFinite(diff[k]) || !Number.isFinite(lb[k])) { ok = false; break; }
        md += diff[k]; ml += lb[k];
      }
      if (!ok) continue;
      md /= window; ml /= window;
      let cov = 0, varL = 0;
      for (let k = start; k <= i; k += 1) {
        cov += (diff[k] - md) * (lb[k] - ml);
        varL += (lb[k] - ml) ** 2;
      }
      cov /= window - 1;
      varL /= window - 1;
      if (varL > 0) beta[i] = cov / varL;
    }
    const spread = la.map((v, i) => Number.isFinite(beta[i]) ? v - beta[i] * lb[i] : NaN_);
    const mu = rollMean(spread, window);
    const sd = rollStd(spread, window);
    const z = spread.map((v, i) => Number.isFinite(sd[i]) && sd[i] !== 0 ? (v - mu[i]) / sd[i] : NaN_);
    let state = 0;
    for (let i = 0; i < t; i += 1) {
      if (Number.isFinite(beta[i]) && Number.isFinite(z[i])) {
        const zi = z[i];
        if (state === 0) {
          if (zi >= entryZ) state = -1;
          else if (zi <= -entryZ) state = 1;
        } else if (Math.abs(zi) <= exitZ) {
          state = 0;
        }
      }
      w[i][ja] += 0.5 * state;
      w[i][jb] -= 0.5 * state;
    }
  }
  const divisor = Math.max(usable.length, 1);
  const scaled = w.map((row) => row.map((v) => v / divisor));
  return shift1(scaled, t);
}

/** 07 双动量 GEM（月末调仓，相对+绝对动量）。 */
function buildM07(input: ModelInput, lookback = 252, topK = 1): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const last = lastOfPeriod(input.dates, "M");
  const out = zeros(t, n);
  let current = new Array<number>(n).fill(0);
  for (let i = 0; i < t; i += 1) {
    if (last[i]) {
      const mom = input.codes.map((_, j) => {
        const close = column(input, j, "close");
        const base = i - lookback;
        if (base < 0 || !Number.isFinite(close[base]) || close[base] === 0) return NaN_;
        return close[i] / close[base] - 1;
      });
      const order = mom.map((v, j) => ({ v: Number.isFinite(v) ? v : -Infinity, j }))
        .sort((a, b) => b.v - a.v || a.j - b.j)
        .slice(0, topK)
        .filter((x) => Number.isFinite(mom[x.j]) && mom[x.j] > 0);
      current = new Array<number>(n).fill(0);
      for (const pick of order) current[pick.j] = 1 / order.length;
    }
    out[i] = [...current];
  }
  return shift1(out, t);
}

/** 08 风险平价 + 波动率目标（月末调仓）。 */
function buildM08(input: ModelInput, volLb = 40, targetVol = 0.10, period: "M" | "W" = "M"): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const returns = input.codes.map((_, j) => pctChange(column(input, j, "close")));
  const vols = returns.map((r) => rollStd(r, volLb).map((v) => v * Math.sqrt(252)));
  const raw = zeros(t, n);
  for (let i = 0; i < t; i += 1) {
    const inv = vols.map((v) => Number.isFinite(v[i]) && v[i] > 0 ? 1 / v[i] : NaN_);
    const total = inv.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
    if (total > 0) for (let j = 0; j < n; j += 1) raw[i][j] = Number.isFinite(inv[j]) ? inv[j] / total : 0;
  }
  const portVol = new Array<number>(t).fill(NaN_);
  for (let i = volLb; i < t; i += 1) {
    const start = i - volLb + 1;
    let cov: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    let ok = true;
    for (let a = 0; a < n; a += 1) {
      for (let b = a; b < n; b += 1) {
        let ma = 0, mb = 0;
        for (let k = start; k <= i; k += 1) { ma += returns[a][k]; mb += returns[b][k]; }
        ma /= volLb; mb /= volLb;
        let acc = 0;
        for (let k = start; k <= i; k += 1) acc += (returns[a][k] - ma) * (returns[b][k] - mb);
        const v = acc / (volLb - 1);
        cov[a][b] = v;
        cov[b][a] = v;
        if (!Number.isFinite(v)) ok = false;
      }
    }
    if (!ok) continue;
    const w = raw[i];
    let quad = 0;
    for (let a = 0; a < n; a += 1) for (let b = 0; b < n; b += 1) quad += w[a] * cov[a][b] * w[b];
    portVol[i] = Math.sqrt(Math.max(quad, 0)) * Math.sqrt(252);
  }
  const ffillV = ffill(portVol);
  const lev = ffillV.map((v) => Number.isFinite(v) && v > 0 ? Math.min(targetVol / v, 1) : 1);
  const last = lastOfPeriod(input.dates, period);
  const out = zeros(t, n);
  let current = new Array<number>(n).fill(0);
  for (let i = 0; i < t; i += 1) {
    if (last[i]) current = raw[i].map((v) => v * lev[i]);
    out[i] = [...current];
  }
  return shift1(out, t);
}

/** 08b 风险平价 + 动量倾斜（月末调仓）。 */
function buildM08b(input: ModelInput, volLb = 40, targetVol = 0.16, momLb = 126, tilt = 0.6): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const returns = input.codes.map((_, j) => pctChange(column(input, j, "close")));
  const vols = returns.map((r) => rollStd(r, volLb).map((v) => v * Math.sqrt(252)));
  const base = zeros(t, n);
  for (let i = 0; i < t; i += 1) {
    const inv = vols.map((v) => Number.isFinite(v[i]) && v[i] > 0 ? 1 / v[i] : NaN_);
    const total = inv.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
    if (total > 0) for (let j = 0; j < n; j += 1) base[i][j] = Number.isFinite(inv[j]) ? inv[j] / total : 0;
  }
  // 横截面动量分位（1..N 平均名次 / N）
  const mom = input.codes.map((_, j) => {
    const close = column(input, j, "close");
    return close.map((v, i) => {
      const b = i - momLb;
      return b >= 0 && Number.isFinite(close[b]) && close[b] !== 0 ? v / close[b] - 1 : NaN_;
    });
  });
  const raw = zeros(t, n);
  for (let i = 0; i < t; i += 1) {
    const vals = mom.map((m) => m[i]);
    const valid = vals.map((v, j) => ({ v, j })).filter((x) => Number.isFinite(x.v));
    const factor = new Array<number>(n).fill(1);
    if (valid.length >= 2) {
      const sorted = [...valid].sort((a, b) => a.v - b.v);
      const rankMap = new Map<number, number>();
      sorted.forEach((x, idx) => rankMap.set(x.j, (idx + 1) / valid.length));
      for (const { j } of valid) factor[j] = 1 + tilt * ((rankMap.get(j) ?? 0.5) - 0.5);
    }
    let row = base[i].map((v, j) => v * factor[j]);
    const s = rowSum(row);
    if (s > 0) row = row.map((v) => v / s);
    raw[i] = row;
  }
  const portVol = new Array<number>(t).fill(NaN_);
  for (let i = volLb; i < t; i += 1) {
    const start = i - volLb + 1;
    const w = raw[i];
    let quad = 0;
    let ok = true;
    for (let a = 0; a < n; a += 1) {
      for (let b = 0; b < n; b += 1) {
        let ma = 0, mb = 0;
        for (let k = start; k <= i; k += 1) { ma += returns[a][k]; mb += returns[b][k]; }
        ma /= volLb; mb /= volLb;
        let acc = 0;
        for (let k = start; k <= i; k += 1) acc += (returns[a][k] - ma) * (returns[b][k] - mb);
        const cov = acc / (volLb - 1);
        if (!Number.isFinite(cov)) { ok = false; break; }
        quad += w[a] * cov * w[b];
      }
      if (!ok) break;
    }
    if (ok) portVol[i] = Math.sqrt(Math.max(quad, 0)) * Math.sqrt(252);
  }
  const ffillV = ffill(portVol);
  const lev = ffillV.map((v) => Number.isFinite(v) && v > 0 ? Math.min((1.5 * targetVol) / v, 1) : 1);
  const last = lastOfPeriod(input.dates, "M");
  const out = zeros(t, n);
  let current = new Array<number>(n).fill(0);
  for (let i = 0; i < t; i += 1) {
    if (last[i]) current = raw[i].map((v) => v * lev[i]);
    out[i] = [...current];
  }
  return shift1(out, t);
}

/** Kalman 局部线性趋势的斜率序列（标量实现，等价于 2×2 矩阵版本）。 */
function kalmanSlope(y: number[], delta: number, obsVol: number): number[] {
  const n = y.length;
  const slopes = new Array<number>(n).fill(NaN_);
  if (n < 5) return slopes;
  let level = y[0];
  let slope = 0;
  // P = [[p11,p12],[p12,p22]]
  let p11 = 1, p12 = 0, p22 = 1;
  const q11 = delta;
  const q22 = delta * 1e-3;
  const r = obsVol ** 2;
  for (let t = 0; t < n; t += 1) {
    // 预测 x = F x
    level = level + slope;
    // P = F P F^T + Q
    const n11 = p11 + p12 + p12 + p22 + q11;
    const n12 = p12 + p22;
    const n22 = p22 + q22;
    p11 = n11; p12 = n12; p22 = n22;
    // 更新：H = [1, 0]
    const sInnov = p11 + r;
    const k1 = p11 / sInnov;
    const k2 = p12 / sInnov;
    const resid = y[t] - level;
    level += k1 * resid;
    slope += k2 * resid;
    // P = (I - K H) P
    const m11 = (1 - k1) * p11;
    const m12 = (1 - k1) * p12;
    const m22 = p22 - k2 * p12;
    p11 = m11; p12 = m12; p22 = m22;
    slopes[t] = slope;
  }
  return slopes;
}

/** 09 Kalman 自适应趋势（0/1 信号，斜率需超过 0.5 个标准差）。 */
function buildM09(input: ModelInput, delta = 1e-4, obsVol = 1): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const raw = zeros(t, n);
  for (let j = 0; j < n; j += 1) {
    const close = column(input, j, "close");
    if (close.filter(Number.isFinite).length < 60) continue;
    const logp = close.map((v) => Math.log(v));
    const diffs = logp.slice(1).map((v, i) => v - logp[i]).filter(Number.isFinite);
    const mean = diffs.reduce((s, v) => s + v, 0) / Math.max(diffs.length, 1);
    const sig = Math.sqrt(diffs.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(diffs.length, 1)) || 1e-3;
    const avg = logp.filter(Number.isFinite).reduce((s, v) => s + v, 0) / Math.max(logp.filter(Number.isFinite).length, 1);
    const slopes = kalmanSlope(logp.map((v) => Number.isFinite(v) ? v : avg), delta, obsVol * sig);
    const slopeStd = rollStd(slopes, 60);
    for (let i = 0; i < t; i += 1) {
      const s = slopes[i];
      if (!Number.isFinite(s)) continue;
      raw[i][j] = s > 0.5 * (Number.isFinite(slopeStd[i]) ? slopeStd[i] : 0) ? 1 : 0;
    }
  }
  for (let i = 0; i < t; i += 1) {
    const s = rowSum(raw[i]);
    if (s > 0) for (let j = 0; j < n; j += 1) raw[i][j] /= s;
  }
  return shift1(raw, t);
}

/** 09b Kalman 连续仓位 + 波动率目标 + EMA 平滑。 */
function buildM09b(input: ModelInput, delta = 0.001, obsVol = 2, volLb = 20, volTarget = 0.20, smooth = 3): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const raw = zeros(t, n);
  for (let j = 0; j < n; j += 1) {
    const close = column(input, j, "close");
    if (close.filter(Number.isFinite).length < 60) continue;
    const logp = close.map((v) => Math.log(v));
    const diffs = logp.slice(1).map((v, i) => v - logp[i]).filter(Number.isFinite);
    const mean = diffs.reduce((s, v) => s + v, 0) / Math.max(diffs.length, 1);
    const sig = Math.sqrt(diffs.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(diffs.length, 1)) || 1e-3;
    const avg = logp.filter(Number.isFinite).reduce((s, v) => s + v, 0) / Math.max(logp.filter(Number.isFinite).length, 1);
    const slopes = kalmanSlope(logp.map((v) => Number.isFinite(v) ? v : avg), delta, obsVol * sig);
    const slopeStd = rollStd(slopes, 60);
    const ret = pctChange(close);
    const vol = rollStd(ret, volLb).map((v) => v * Math.sqrt(252));
    for (let i = 0; i < t; i += 1) {
      const s = slopes[i];
      const sd = slopeStd[i];
      if (!Number.isFinite(s) || !Number.isFinite(sd) || sd === 0) continue;
      const strength = Math.min(Math.max(s / sd, 0), 2) / 2;
      const vscale = Number.isFinite(vol[i]) && vol[i] > 0 ? Math.min(volTarget / vol[i], 1) : 0;
      raw[i][j] = strength * vscale;
    }
  }
  for (let j = 0; j < n; j += 1) {
    const series = ewmSpan(raw.map((row) => row[j]), smooth);
    for (let i = 0; i < t; i += 1) raw[i][j] = series[i];
  }
  return shift1(capRows(raw), t);
}

/* ------------------------------ m10 GBDT ------------------------------ */

interface TreeNode {
  feat: number;
  thr: number;
  left: TreeNode | null;
  right: TreeNode | null;
  value: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantiles(values: number[], count: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (let k = 1; k <= count; k += 1) {
    const q = (k / (count + 1)) * (sorted.length - 1);
    const lo = Math.floor(q);
    const hi = Math.ceil(q);
    const v = lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (q - lo);
    if (Number.isFinite(v)) out.push(v);
  }
  return [...new Set(out)];
}

function fitTree(X: number[][], g: number[], h: number[], depth: number, minLeaf: number, rand: () => number): TreeNode {
  const G = g.reduce((s, v) => s + v, 0);
  const H = h.reduce((s, v) => s + v, 0);
  const node: TreeNode = { feat: -1, thr: 0, left: null, right: null, value: -G / (H + 1e-6) };
  if (depth <= 0 || X.length < 2 * minLeaf) return node;

  const nFeat = X[0].length;
  const order = Array.from({ length: nFeat }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  let bestGain = 0;
  let bestFeat = -1;
  let bestThr = 0;
  const lam = 1;
  const parent = (G * G) / (H + lam);

  for (const f of order.slice(0, Math.min(nFeat, 12))) {
    const col = X.map((row) => row[f]);
    for (const thr of quantiles(col, 8)) {
      let Gl = 0, Hl = 0, nl = 0;
      for (let i = 0; i < X.length; i += 1) {
        if (col[i] <= thr) { Gl += g[i]; Hl += h[i]; nl += 1; }
      }
      if (nl < minLeaf || X.length - nl < minLeaf) continue;
      const Gr = G - Gl;
      const Hr = H - Hl;
      const gain = (Gl * Gl) / (Hl + lam) + (Gr * Gr) / (Hr + lam) - parent;
      if (gain > bestGain) { bestGain = gain; bestFeat = f; bestThr = thr; }
    }
  }
  if (bestFeat < 0) return node;

  const leftIdx: number[] = [];
  const rightIdx: number[] = [];
  for (let i = 0; i < X.length; i += 1) (X[i][bestFeat] <= bestThr ? leftIdx : rightIdx).push(i);
  node.feat = bestFeat;
  node.thr = bestThr;
  node.left = fitTree(leftIdx.map((i) => X[i]), leftIdx.map((i) => g[i]), leftIdx.map((i) => h[i]), depth - 1, minLeaf, rand);
  node.right = fitTree(rightIdx.map((i) => X[i]), rightIdx.map((i) => g[i]), rightIdx.map((i) => h[i]), depth - 1, minLeaf, rand);
  return node;
}

function predictTree(node: TreeNode, row: number[]): number {
  let cur = node;
  while (cur.feat >= 0 && cur.left && cur.right) cur = row[cur.feat] <= cur.thr ? cur.left : cur.right;
  return cur.value;
}

function fitGbdt(X: number[][], y: number[], nTrees: number, depth: number, lr: number, seed = 7) {
  const rand = mulberry32(seed);
  const mean = y.reduce((s, v) => s + v, 0) / y.length;
  const p = Math.min(Math.max(mean, 1e-4), 1 - 1e-4);
  const base = Math.log(p / (1 - p));
  const pred = new Array<number>(y.length).fill(base);
  const trees: TreeNode[] = [];
  for (let m = 0; m < nTrees; m += 1) {
    const g = pred.map((v, i) => 1 / (1 + Math.exp(-v)) - y[i]);
    const h = pred.map((v) => {
      const ph = 1 / (1 + Math.exp(-v));
      return ph * (1 - ph);
    });
    const tree = fitTree(X, g, h, depth, 20, rand);
    for (let i = 0; i < pred.length; i += 1) pred[i] += lr * predictTree(tree, X[i]);
    trees.push(tree);
  }
  return { base, trees, lr };
}

function predictGbdt(model: { base: number; trees: TreeNode[]; lr: number }, row: number[]): number {
  let pred = model.base;
  for (const tree of model.trees) pred += model.lr * predictTree(tree, row);
  return 1 / (1 + Math.exp(-pred));
}

/** 10 梯度提升 ML 择时（滚动训练，仅用已实现标签）。 */
function buildM10(input: ModelInput, horizon = 5, trainDays = 504, nTrees = 40, depth = 3, lr = 0.08, topK = 2, thr = 0.55): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const close = input.codes.map((_, j) => column(input, j, "close"));
  const ret = close.map((c) => pctChange(c));
  const features: number[][][] = []; // [t][j][f]
  const means60 = close.map((c) => rollMean(c, 60));
  const means20 = close.map((c) => rollMean(c, 20));
  const sd20 = close.map((c) => rollStd(c, 20));
  const vol20 = ret.map((r) => rollStd(r, 20).map((v) => v * Math.sqrt(252)));
  const vol60 = ret.map((r) => rollStd(r, 60).map((v) => v * Math.sqrt(252)));
  const hi60 = close.map((c) => rollMax(c, 60));
  const lo60 = close.map((c) => rollMin(c, 60));
  for (let i = 0; i < t; i += 1) {
    const row: number[][] = [];
    for (let j = 0; j < n; j += 1) {
      const c = close[j];
      const mom = (k: number) => {
        const b = i - k;
        return b >= 0 && Number.isFinite(c[b]) && c[b] !== 0 ? c[i] / c[b] - 1 : NaN_;
      };
      const up = ret[j].slice(Math.max(0, i - 13), i + 1).filter((v) => v > 0);
      const dn = ret[j].slice(Math.max(0, i - 13), i + 1).filter((v) => v < 0).map((v) => -v);
      const avgUp = up.length ? up.reduce((s, v) => s + v, 0) / 14 : 0;
      const avgDn = dn.length ? dn.reduce((s, v) => s + v, 0) / 14 : 0;
      const rsi = avgDn > 0 ? 100 - 100 / (1 + avgUp / avgDn) : NaN_;
      row.push([
        mom(5), mom(20), mom(60), mom(120),
        vol20[j][i], vol60[j][i],
        Number.isFinite(means20[j][i]) ? c[i] / means20[j][i] - 1 : NaN_,
        Number.isFinite(means60[j][i]) ? c[i] / means60[j][i] - 1 : NaN_,
        Number.isFinite(means60[j][i]) && means60[j][i] !== 0 ? means20[j][i] / means60[j][i] - 1 : NaN_,
        Number.isFinite(sd20[j][i]) && sd20[j][i] !== 0 ? (c[i] - means20[j][i]) / sd20[j][i] : NaN_,
        rsi,
        Number.isFinite(hi60[j][i]) && hi60[j][i] !== lo60[j][i] ? (c[i] - lo60[j][i]) / (hi60[j][i] - lo60[j][i]) : NaN_,
      ]);
    }
    features.push(row);
  }
  const w = zeros(t, n);
  let model: ReturnType<typeof fitGbdt> | null = null;
  let lastTrain = -1;
  for (let i = 252; i < t; i += 1) {
    const trainEnd = i - horizon;
    const trainStart = Math.max(0, trainEnd - trainDays);
    if (trainEnd - trainStart < 200) continue;
    if (!model || i - lastTrain >= horizon * 10) {
      const X: number[][] = [];
      const y: number[] = [];
      for (let k = trainStart; k < trainEnd; k += 1) {
        for (let j = 0; j < n; j += 1) {
          const f = features[k][j];
          const fut = k + horizon < t && Number.isFinite(close[j][k]) && close[j][k] !== 0
            ? close[j][k + horizon] / close[j][k] - 1 : NaN_;
          if (!Number.isFinite(fut) || f.some((v) => !Number.isFinite(v))) continue;
          X.push(f);
          y.push(fut > 0 ? 1 : 0);
        }
      }
      if (X.length < 300) continue;
      model = fitGbdt(X, y, nTrees, depth, lr);
      lastTrain = i;
    }
    const probs = features[i].map((f) => f.some((v) => !Number.isFinite(v)) ? NaN_ : predictGbdt(model!, f));
    const order = probs.map((v, j) => ({ v: Number.isFinite(v) ? v : -1, j })).sort((a, b) => b.v - a.v);
    const picks = order.slice(0, topK).filter((p) => Number.isFinite(probs[p.j]) && probs[p.j] >= thr);
    if (picks.length) for (const p of picks) w[i][p.j] = 1 / picks.length;
  }
  return shift1(w, t);
}

/** 11 估值分位（价格分位代理，756 日窗口）。 */
function buildM11(input: ModelInput, window = 756, buyPct = 0.3, sellPct = 0.7): WeightMatrix {
  const t = input.dates.length;
  const n = input.codes.length;
  const out = zeros(t, n);
  const holding = new Array<boolean>(n).fill(false);
  const minPeriods = Math.floor(window / 2);
  // 分位序列每列只算一次（放进双重循环里会退化成 O(T²·N·window)）
  const pcts = input.codes.map((_, j) => rollRankPct(column(input, j, "close"), window, minPeriods));
  for (let i = 0; i < t; i += 1) {
    let row = new Array<number>(n).fill(0);
    for (let j = 0; j < n; j += 1) {
      const pct = pcts[j][i];
      if (!Number.isFinite(pct)) {
        row[j] = holding[j] ? 1 : 0;
        continue;
      }
      if (holding[j]) {
        if (pct > sellPct) holding[j] = false;
        else row[j] = 1;
      } else if (pct < buyPct) {
        holding[j] = true;
        row[j] = 1;
      }
    }
    const s = rowSum(row);
    out[i] = s > 0 ? row.map((v) => v / s) : row;
  }
  return shift1(out, t);
}

/* ------------------------------ 模型清单 ------------------------------ */

export interface QuantModelSpec {
  id: string;
  name: string;
  file: string;
  cls: string;
  build: (input: ModelInput) => WeightMatrix;
}

export const QUANT_MODELS: QuantModelSpec[] = [
  { id: "m01", name: "01_双均线趋势跟踪", file: "m01_dual_ma", cls: "趋势跟踪", build: (i) => buildM01(i) },
  { id: "m02", name: "02_唐奇安突破+ATR仓位", file: "m02_donchian_atr", cls: "通道突破", build: (i) => buildM02(i) },
  { id: "m02b", name: "02b_唐奇安+吊灯止损", file: "m02b_donchian_chandelier", cls: "通道突破", build: (i) => buildM02b(i) },
  { id: "m03", name: "03_时序动量+波动率目标", file: "m03_tsmom", cls: "时序动量", build: (i) => buildM03(i) },
  { id: "m04", name: "04_截面动量轮动", file: "m04_xs_momentum", cls: "截面动量", build: (i) => buildM04(i) },
  { id: "m05", name: "05_布林带均值回归", file: "m05_bollinger_mr", cls: "均值回归", build: (i) => buildM05(i) },
  { id: "m06", name: "06_协整配对交易", file: "m06_pairs", cls: "统计套利", build: (i) => buildM06(i) },
  { id: "m07", name: "07_双动量GEM轮动", file: "m07_dual_momentum", cls: "大类资产轮动", build: (i) => buildM07(i) },
  { id: "m08", name: "08_风险平价+波动率目标", file: "m08_risk_parity", cls: "风险预算", build: (i) => buildM08(i) },
  { id: "m08b", name: "08b_风险平价+动量倾斜", file: "m08b_risk_parity_mom", cls: "风险预算", build: (i) => buildM08b(i) },
  { id: "m09", name: "09_Kalman自适应趋势", file: "m09_kalman_trend", cls: "状态空间", build: (i) => buildM09(i) },
  { id: "m09b", name: "09b_Kalman连续仓位", file: "m09b_kalman_continuous", cls: "状态空间", build: (i) => buildM09b(i) },
  { id: "m10", name: "10_梯度提升ML择时", file: "m10_ml_gbdt", cls: "机器学习", build: (i) => buildM10(i) },
  { id: "m11", name: "11_估值分位策略", file: "m11_valuation", cls: "估值分位", build: (i) => buildM11(i) },
];

export function historyToModelInput(history: QuantHistory): ModelInput {
  const codes = QUANT_ASSETS.map((asset) => asset.code) as QuantAssetCode[];
  const pick = (rows: Record<string, number>[]) => rows.map((row) => codes.map((code) => row[code]));
  return {
    dates: history.dates,
    codes,
    close: pick(history.close as Record<string, number>[]),
    high: pick(history.high as Record<string, number>[]),
    low: pick(history.low as Record<string, number>[]),
  };
}
