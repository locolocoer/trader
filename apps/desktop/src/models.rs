#![allow(dead_code)]

use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUser {
    pub id: i64,
    pub union_id: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub avatar: Option<String>,
    pub role: Option<String>,
}

impl SessionUser {
    pub fn display_name(&self) -> String {
        self.name
            .clone()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| format!("用户 {}", self.id))
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundInfo {
    pub code: String,
    pub name: String,
    pub asset_class: String,
    pub allocation_key: String,
    pub category: String,
    pub company: Option<String>,
    pub latest_nav: Option<f64>,
    pub nav_date: Option<String>,
    pub nav_source: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPosition {
    pub code: String,
    pub name: String,
    pub asset_class: String,
    pub asset_class_label: String,
    pub allocation_key: String,
    pub category: String,
    pub company: Option<String>,
    pub shares: f64,
    pub cost_basis: f64,
    pub avg_cost: f64,
    pub latest_nav: f64,
    pub nav_date: String,
    pub market_value: f64,
    pub holding_pnl: f64,
    pub holding_return: f64,
    pub realized_pnl: f64,
    pub total_pnl: f64,
    pub total_return: f64,
    pub total_buy_cost: f64,
    pub weight: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPlanView {
    pub id: i64,
    pub fund_code: String,
    pub amount: f64,
    pub frequency: String,
    pub weekday: Option<i64>,
    pub day_of_month: Option<i64>,
    pub start_date: String,
    pub end_date: Option<String>,
    pub enabled: bool,
    pub auto_execute: bool,
    pub platform: Option<String>,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub fund_name: String,
    pub asset_class: String,
    pub pending_count: u32,
    pub last_executed_date: Option<String>,
    pub next_execution_date: Option<String>,
    pub history: Vec<FundPlanHistoryEntry>,
    pub history_summary: FundPlanHistorySummary,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPlanHistoryEntry {
    pub scheduled_date: String,
    pub status: String,
    pub amount: f64,
    pub shares: Option<f64>,
    pub nav: Option<f64>,
    pub date: Option<String>,
    pub transaction_id: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPlanHistorySummary {
    pub total: u32,
    pub executed_count: u32,
    pub executed_amount: f64,
    pub confirming_count: u32,
    pub confirming_amount: f64,
    pub invested_amount: f64,
    pub pending_count: u32,
    pub skipped_count: u32,
    pub revoked_count: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPendingOrder {
    pub id: i64,
    pub plan_id: i64,
    pub fund_code: String,
    pub scheduled_date: String,
    pub amount: f64,
    pub platform: Option<String>,
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundTransaction {
    pub id: i64,
    pub fund_code: String,
    pub plan_id: Option<i64>,
    pub scheduled_date: Option<String>,
    pub date: String,
    pub kind: String,
    pub amount: f64,
    pub shares: f64,
    pub nav: f64,
    pub fee: f64,
    pub platform: Option<String>,
    pub note: Option<String>,
    pub source: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPerformancePoint {
    pub date: String,
    pub total_value: f64,
    pub net_flow: f64,
    pub cumulative_profit: f64,
    pub cumulative_return: f64,
    pub daily_profit: Option<f64>,
    pub daily_return: Option<f64>,
    pub cumulative_buy_cost: f64,
    pub cost_return: Option<f64>,
    pub target_cumulative_return: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPerformanceSummary {
    pub elapsed_days: u32,
    pub cumulative_profit: f64,
    pub cumulative_return: f64,
    pub annualized_return: Option<f64>,
    pub target_status: String,
    pub latest_daily_return: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundPerformanceSeries {
    pub points: Vec<FundPerformancePoint>,
    pub summary: FundPerformanceSummary,
}

impl Default for FundPerformanceSeries {
    fn default() -> Self {
        Self {
            points: Vec::new(),
            summary: FundPerformanceSummary {
                elapsed_days: 0,
                cumulative_profit: 0.0,
                cumulative_return: 0.0,
                annualized_return: None,
                target_status: "empty".to_owned(),
                latest_daily_return: None,
            },
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundCategorySummary {
    pub key: String,
    pub label: String,
    pub target: Option<f64>,
    pub color: String,
    pub market_value: f64,
    pub weight: f64,
    pub fund_count: u32,
    pub profit: f64,
    pub funds: Vec<FundPosition>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundTotals {
    pub market_value: f64,
    pub cost_basis: f64,
    pub holding_pnl: f64,
    pub holding_return: f64,
    pub realized_pnl: f64,
    pub total_pnl: f64,
    pub total_return: f64,
    pub total_buy_cost: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundDashboard {
    pub as_of: String,
    pub funds: Vec<FundInfo>,
    pub positions: Vec<FundPosition>,
    pub plans: Vec<FundPlanView>,
    pub pending_orders: Vec<FundPendingOrder>,
    pub dca_invested_amount: f64,
    pub transactions: Vec<FundTransaction>,
    pub total: FundTotals,
    pub categories: Vec<FundCategorySummary>,
    pub performance: FundPerformanceSeries,
    pub fund_performance: HashMap<String, FundPerformanceSeries>,
    pub nav_updated_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CashAccount {
    pub balance: f64,
    pub calibrated_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MarketQuote {
    pub label: String,
    pub price: f64,
    #[serde(rename = "previousClose")]
    pub previous_close: Option<f64>,
    #[serde(rename = "changePercent")]
    pub change_percent: f64,
    #[serde(rename = "quoteTime")]
    pub quote_time: String,
    pub source: String,
    #[serde(default)]
    pub stale: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketQuotes {
    pub fetched_at: String,
    pub quotes: BTreeMap<String, MarketQuote>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MarketHistoryPoint {
    pub date: String,
    pub value: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketHistory {
    pub asset: String,
    pub symbol: String,
    pub price: f64,
    pub previous_close: f64,
    pub change_percent: f64,
    pub quote_time: String,
    #[serde(rename = "return1y")]
    pub return1y: f64,
    pub drawdown: f64,
    pub ma200_deviation: f64,
    pub year_high: f64,
    pub year_low: f64,
    pub history: Vec<MarketHistoryPoint>,
    pub intraday: Vec<MarketHistoryPoint>,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntradayPayload {
    pub asset: String,
    pub price: f64,
    pub previous_close: f64,
    pub change_percent: f64,
    pub quote_time: String,
    pub intraday: Vec<MarketHistoryPoint>,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone)]
pub struct IndicatorPoint {
    pub date: String,
    pub value: f64,
    pub ma20: Option<f64>,
    pub ma50: Option<f64>,
    pub ma200: Option<f64>,
    pub rsi14: Option<f64>,
    pub dif: Option<f64>,
    pub dea: Option<f64>,
    pub macd: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct IndicatorExplanation {
    pub trend: String,
    pub rsi: String,
    pub momentum: String,
}

pub const ALLOCATION_KEYS: [&str; 8] = [
    "csi300", "nasdaq", "sp500", "dividend", "tech", "bond", "gold", "cash",
];

pub fn allocation_label(key: &str) -> &'static str {
    match key {
        "csi300" => "沪深300",
        "nasdaq" => "纳指100",
        "sp500" => "标普500",
        "dividend" => "标普红利低波50",
        "tech" => "其他科技",
        "bond" => "债券基金",
        "gold" => "黄金",
        "cash" => "现金",
        _ => "其他",
    }
}

pub fn allocation_target(key: &str) -> Option<f64> {
    match key {
        "csi300" => Some(5.0),
        "nasdaq" => Some(45.0),
        "sp500" => Some(10.0),
        "dividend" => Some(5.0),
        "tech" => Some(15.0),
        "bond" => Some(15.0),
        "gold" => Some(5.0),
        _ => None,
    }
}

pub fn allocation_color(key: &str) -> egui::Color32 {
    match key {
        "csi300" => egui::Color32::from_rgb(0x5e, 0xea, 0xd4),
        "nasdaq" => egui::Color32::from_rgb(0x60, 0xa5, 0xfa),
        "sp500" => egui::Color32::from_rgb(0xf4, 0x72, 0xb6),
        "dividend" => egui::Color32::from_rgb(0xfb, 0xbf, 0x24),
        "tech" => egui::Color32::from_rgb(0xa7, 0x8b, 0xfa),
        "bond" => egui::Color32::from_rgb(0x34, 0xd3, 0x99),
        "gold" => egui::Color32::from_rgb(0xfb, 0x92, 0x3c),
        _ => egui::Color32::from_rgb(0x94, 0xa3, 0xb8),
    }
}

pub fn asset_class_label(asset_class: &str) -> &'static str {
    match asset_class {
        "cn_equity_broad" => "A股宽基",
        "cn_equity_sector" => "A股行业/主题",
        "hk_equity" => "港股",
        "us_equity_broad" => "美股宽基",
        "us_equity_sector" => "美股行业/主题",
        "global_equity" => "全球/海外股票",
        "bond_cn" => "境内债券",
        "bond_us" => "美元债",
        "gold" => "黄金",
        "commodity" => "商品",
        "cash" => "货币/现金管理",
        "alternative" => "另类",
        _ => "其他",
    }
}

pub fn frequency_label(frequency: &str, weekday: Option<i64>, day_of_month: Option<i64>) -> String {
    match frequency {
        "daily" => "每个交易日".to_owned(),
        "weekly" => format!("每周{}", weekday_name(weekday.unwrap_or(1))),
        "monthly" => format!("每月 {} 日", day_of_month.unwrap_or(1)),
        _ => frequency.to_owned(),
    }
}

fn weekday_name(weekday: i64) -> &'static str {
    match weekday {
        1 => "一",
        2 => "二",
        3 => "三",
        4 => "四",
        5 => "五",
        6 => "六",
        7 => "日",
        _ => "一",
    }
}
