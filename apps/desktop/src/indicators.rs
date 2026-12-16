use crate::models::{IndicatorExplanation, IndicatorPoint, MarketHistoryPoint};

fn ema(values: &[f64], period: usize) -> Vec<f64> {
    let alpha = 2.0 / (period as f64 + 1.0);
    let mut result = Vec::with_capacity(values.len());
    for (index, value) in values.iter().enumerate() {
        if index == 0 {
            result.push(*value);
        } else {
            result.push(alpha * value + (1.0 - alpha) * result[index - 1]);
        }
    }
    result
}

fn sma(values: &[f64], index: usize, period: usize) -> Option<f64> {
    if index + 1 < period {
        return None;
    }
    let start = index + 1 - period;
    Some(values[start..=index].iter().sum::<f64>() / period as f64)
}

pub fn calculate_indicators(history: &[MarketHistoryPoint]) -> Vec<IndicatorPoint> {
    let values: Vec<f64> = history.iter().map(|point| point.value).collect();
    let ema12 = ema(&values, 12);
    let ema26 = ema(&values, 26);
    let dif: Vec<f64> = values
        .iter()
        .enumerate()
        .map(|(index, _)| ema12[index] - ema26[index])
        .collect();
    let dea = ema(&dif, 9);
    let mut average_gain = 0.0;
    let mut average_loss = 0.0;
    history
        .iter()
        .enumerate()
        .map(|(index, point)| {
            let mut rsi14 = None;
            if index > 0 && index <= 14 {
                let change = values[index] - values[index - 1];
                average_gain += change.max(0.0) / 14.0;
                average_loss += (-change).max(0.0) / 14.0;
                if index == 14 {
                    rsi14 = if average_loss == 0.0 {
                        Some(100.0)
                    } else {
                        Some(100.0 - 100.0 / (1.0 + average_gain / average_loss))
                    };
                }
            } else if index > 14 {
                let change = values[index] - values[index - 1];
                average_gain = (average_gain * 13.0 + change.max(0.0)) / 14.0;
                average_loss = (average_loss * 13.0 + (-change).max(0.0)) / 14.0;
                rsi14 = if average_loss == 0.0 {
                    Some(100.0)
                } else {
                    Some(100.0 - 100.0 / (1.0 + average_gain / average_loss))
                };
            }
            IndicatorPoint {
                date: point.date.clone(),
                value: point.value,
                ma20: sma(&values, index, 20),
                ma50: sma(&values, index, 50),
                ma200: sma(&values, index, 200),
                rsi14,
                dif: Some(dif[index]),
                dea: Some(dea[index]),
                macd: Some(2.0 * (dif[index] - dea[index])),
            }
        })
        .collect()
}

pub fn explain_indicators(points: &[IndicatorPoint]) -> IndicatorExplanation {
    let Some(latest) = points.last() else {
        return IndicatorExplanation {
            trend: "数据不足".to_owned(),
            rsi: "数据不足".to_owned(),
            momentum: "数据不足".to_owned(),
        };
    };
    let trend = match (latest.ma20, latest.ma50) {
        (Some(ma20), Some(ma50)) if latest.value > ma20 && ma20 > ma50 => "短期偏强",
        (Some(ma20), Some(ma50)) if latest.value < ma20 && ma20 < ma50 => "短期偏弱",
        (Some(_), Some(_)) => "短期震荡",
        _ => "均线数据不足",
    };
    let rsi = match latest.rsi14 {
        None => "RSI 数据不足",
        Some(value) if value >= 70.0 => "偏热，留意回撤",
        Some(value) if value <= 30.0 => "偏冷，可能超跌",
        Some(_) => "RSI 处于中性区",
    };
    let momentum = match (latest.dif, latest.dea) {
        (Some(dif), Some(dea)) if dif > dea => "短期动能偏强",
        (Some(_), Some(_)) => "短期动能偏弱",
        _ => "MACD 数据不足",
    };
    IndicatorExplanation {
        trend: trend.to_owned(),
        rsi: rsi.to_owned(),
        momentum: momentum.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indicators_compute_after_enough_points() {
        let points: Vec<MarketHistoryPoint> = (0..30)
            .map(|index| MarketHistoryPoint {
                date: format!("2026-01-{:02}", index + 1),
                value: 100.0 + index as f64,
            })
            .collect();
        let indicators = calculate_indicators(&points);
        assert_eq!(indicators.len(), 30);
        assert!(indicators[19].ma20.is_some());
        assert!(indicators[18].ma20.is_none());
        assert!(indicators[14].rsi14.is_some());
        assert!(indicators.last().unwrap().ma20.is_some());
        assert!(indicators.last().unwrap().macd.is_some());
    }
}
