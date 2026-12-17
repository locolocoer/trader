use crate::models::{FundInfo, FundPlanView};
use chrono::NaiveDate;
use serde_json::{json, Value};

pub fn today_string() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

fn optional_text(value: &str) -> Option<String> {
    let value = value.trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_owned())
    }
}

fn valid_date(value: &str, label: &str) -> Result<(), String> {
    if NaiveDate::parse_from_str(value, "%Y-%m-%d").is_err() {
        return Err(format!("{label}格式应为 YYYY-MM-DD"));
    }
    Ok(())
}

#[derive(Debug, Clone)]
pub struct PlanFormState {
    pub editing_id: Option<i64>,
    pub fund_code: String,
    pub fund_name: String,
    pub category: String,
    pub amount: String,
    pub frequency: String,
    pub weekday: i64,
    pub day_of_month: i64,
    pub start_date: String,
    pub end_date: String,
    pub enabled: bool,
    pub auto_execute: bool,
    pub platform: String,
    pub note: String,
    pub error: String,
}

impl PlanFormState {
    pub fn new(fund: &FundInfo) -> Self {
        Self {
            editing_id: None,
            fund_code: fund.code.clone(),
            fund_name: fund.name.clone(),
            category: fund.allocation_key.clone(),
            amount: "1000".to_owned(),
            frequency: "monthly".to_owned(),
            weekday: 1,
            day_of_month: 1,
            start_date: today_string(),
            end_date: String::new(),
            enabled: true,
            auto_execute: true,
            platform: String::new(),
            note: String::new(),
            error: String::new(),
        }
    }

    pub fn from_plan(plan: &FundPlanView, category: &str) -> Self {
        Self {
            editing_id: Some(plan.id),
            fund_code: plan.fund_code.clone(),
            fund_name: plan.fund_name.clone(),
            category: category.to_owned(),
            amount: plan.amount.to_string(),
            frequency: plan.frequency.clone(),
            weekday: plan.weekday.unwrap_or(1),
            day_of_month: plan.day_of_month.unwrap_or(1),
            start_date: plan.start_date.clone(),
            end_date: plan.end_date.clone().unwrap_or_default(),
            enabled: plan.enabled,
            auto_execute: plan.auto_execute,
            platform: plan.platform.clone().unwrap_or_default(),
            note: plan.note.clone().unwrap_or_default(),
            error: String::new(),
        }
    }

    pub fn input_json(&self) -> Result<Value, String> {
        let amount: f64 = self
            .amount
            .trim()
            .parse()
            .map_err(|_| "请输入有效的每期金额".to_owned())?;
        if !amount.is_finite() || amount <= 0.0 {
            return Err("请输入大于 0 的每期金额".to_owned());
        }
        if !matches!(self.frequency.as_str(), "daily" | "weekly" | "monthly") {
            return Err("请选择定投频率".to_owned());
        }
        valid_date(&self.start_date, "开始日期")?;
        if !self.end_date.trim().is_empty() {
            valid_date(&self.end_date, "结束日期")?;
            if self.end_date < self.start_date {
                return Err("结束日期不能早于开始日期".to_owned());
            }
        }
        Ok(json!({
            "fundCode": self.fund_code,
            "amount": amount,
            "frequency": self.frequency,
            "weekday": if self.frequency == "weekly" { Some(self.weekday) } else { None },
            "dayOfMonth": if self.frequency == "monthly" { Some(self.day_of_month) } else { None },
            "startDate": self.start_date,
            "endDate": optional_text(&self.end_date),
            "enabled": self.enabled,
            "autoExecute": self.auto_execute,
            "platform": optional_text(&self.platform),
            "note": optional_text(&self.note),
        }))
    }
}

#[derive(Debug, Clone)]
pub struct ManualFormState {
    pub fund_code: String,
    pub fund_name: String,
    pub date: String,
    pub kind: String,
    pub amount: String,
    pub fee: String,
    pub platform: String,
    pub note: String,
    pub error: String,
}

impl ManualFormState {
    pub fn new(fund_code: String, fund_name: String, default_date: String) -> Self {
        Self {
            fund_code,
            fund_name,
            date: default_date,
            kind: "buy".to_owned(),
            amount: String::new(),
            fee: "0".to_owned(),
            platform: String::new(),
            note: String::new(),
            error: String::new(),
        }
    }

    pub fn input_json(&self) -> Result<Value, String> {
        let amount: f64 = self
            .amount
            .trim()
            .parse()
            .map_err(|_| "请输入有效的交易数量".to_owned())?;
        if !amount.is_finite() || amount <= 0.0 {
            return Err(if self.kind == "buy" {
                "请输入大于 0 的买入金额".to_owned()
            } else {
                "请输入大于 0 的卖出份额".to_owned()
            });
        }
        let fee: f64 = self.fee.trim().parse().unwrap_or(0.0);
        if !fee.is_finite() || fee < 0.0 {
            return Err("手续费不能为负数".to_owned());
        }
        if self.kind == "buy" && fee >= amount {
            return Err("手续费不能大于等于买入金额".to_owned());
        }
        valid_date(&self.date, "交易日期")?;
        Ok(json!({
            "fundCode": self.fund_code,
            "date": self.date,
            "kind": self.kind,
            "amount": amount,
            "fee": fee,
            "platform": optional_text(&self.platform),
            "note": optional_text(&self.note),
        }))
    }
}

#[derive(Debug, Clone, Default)]
pub struct OpeningRow {
    pub shares: String,
    pub cost_basis: String,
    pub platform: String,
    pub note: String,
}

#[derive(Debug, Clone)]
pub struct OpeningFormState {
    pub fund_code: String,
    pub fund_name: String,
    pub rows: Vec<OpeningRow>,
    pub error: String,
}

impl OpeningFormState {
    pub fn new(fund_code: String, fund_name: String) -> Self {
        Self {
            fund_code,
            fund_name,
            rows: vec![OpeningRow::default()],
            error: String::new(),
        }
    }

    pub fn input_json(&self) -> Result<Value, String> {
        if self.rows.is_empty() {
            return Err("请至少添加一笔期初持仓".to_owned());
        }
        let mut entries = Vec::with_capacity(self.rows.len());
        for (index, row) in self.rows.iter().enumerate() {
            let shares: f64 = row
                .shares
                .trim()
                .parse()
                .map_err(|_| format!("第 {} 笔份额格式不正确", index + 1))?;
            if !shares.is_finite() || shares <= 0.0 {
                return Err(format!("第 {} 笔份额需要大于 0", index + 1));
            }
            let cost_basis: f64 = row
                .cost_basis
                .trim()
                .parse()
                .map_err(|_| format!("第 {} 笔成本格式不正确", index + 1))?;
            if !cost_basis.is_finite() || cost_basis < 0.0 {
                return Err(format!("第 {} 笔成本需要大于等于 0", index + 1));
            }
            entries.push(json!({
                "shares": shares,
                "costBasis": cost_basis,
                "platform": optional_text(&row.platform),
                "note": optional_text(&row.note),
            }));
        }
        Ok(json!({
            "fundCode": self.fund_code,
            "entries": entries,
        }))
    }
}

#[derive(Debug, Clone)]
pub struct AddFundFormState {
    pub code: String,
    pub initial_category: Option<String>,
    pub allocation: String,
    pub category_touched: bool,
    pub action: String,
    pub resolved: Option<FundInfo>,
    pub plan: Option<PlanFormState>,
    pub opening: Option<OpeningFormState>,
    pub resolving: bool,
    pub error: String,
}

#[derive(Debug, Clone)]
pub struct AddFundSubmission {
    pub path: &'static str,
    pub input: Value,
}

impl AddFundFormState {
    pub fn new(initial_category: Option<String>) -> Self {
        let allocation = initial_category.clone().unwrap_or_default();
        Self {
            code: String::new(),
            initial_category,
            allocation,
            category_touched: false,
            action: "plan".to_owned(),
            resolved: None,
            plan: None,
            opening: None,
            resolving: false,
            error: String::new(),
        }
    }

    pub fn validate_code(&self) -> Result<(), String> {
        let code = self.code.trim();
        if code.len() != 6 || !code.chars().all(|ch| ch.is_ascii_digit()) {
            return Err("基金代码应为 6 位数字".to_owned());
        }
        Ok(())
    }

    pub fn submission(&self) -> Result<AddFundSubmission, String> {
        match self.action.as_str() {
            "plan" => {
                let plan = self
                    .plan
                    .as_ref()
                    .ok_or_else(|| "请先识别基金".to_owned())?;
                Ok(AddFundSubmission {
                    path: "fund.plan.create",
                    input: plan.input_json()?,
                })
            }
            "opening" => {
                let opening = self
                    .opening
                    .as_ref()
                    .ok_or_else(|| "请先识别基金".to_owned())?;
                Ok(AddFundSubmission {
                    path: "fund.opening.createMany",
                    input: opening.input_json()?,
                })
            }
            _ => Err("请选择添加方式".to_owned()),
        }
    }
}

#[derive(Debug, Clone)]
pub enum ConfirmAction {
    DeletePlan {
        id: i64,
        code: String,
        category: String,
    },
    ResetPlan {
        id: i64,
        code: String,
        category: String,
    },
    DeleteTransaction {
        id: i64,
        code: String,
    },
}

#[derive(Debug, Clone)]
pub struct ConfirmState {
    pub title: String,
    pub description: String,
    pub confirm_label: String,
    pub action: ConfirmAction,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_fund() -> FundInfo {
        FundInfo {
            code: "000001".to_owned(),
            name: "测试基金".to_owned(),
            asset_class: "other".to_owned(),
            allocation_key: "other".to_owned(),
            category: "其他".to_owned(),
            company: None,
            latest_nav: Some(1.25),
            nav_date: Some("2026-12-16".to_owned()),
            nav_source: "test".to_owned(),
        }
    }

    #[test]
    fn plan_form_only_sends_frequency_specific_schedule() {
        let fund = sample_fund();
        let mut form = PlanFormState::new(&fund);
        form.amount = "500".to_owned();
        form.frequency = "weekly".to_owned();
        form.weekday = 3;
        form.start_date = "2026-12-17".to_owned();
        form.end_date = "2027-01-31".to_owned();
        form.platform = "支付宝".to_owned();
        let input = form.input_json().expect("valid plan");
        assert_eq!(input["fundCode"], "000001");
        assert_eq!(input["amount"], 500.0);
        assert_eq!(input["weekday"], 3);
        assert!(input["dayOfMonth"].is_null());
        assert_eq!(input["platform"], "支付宝");
    }

    #[test]
    fn plan_form_rejects_reversed_dates() {
        let fund = sample_fund();
        let mut form = PlanFormState::new(&fund);
        form.start_date = "2026-12-17".to_owned();
        form.end_date = "2026-12-16".to_owned();
        assert!(form.input_json().unwrap_err().contains("结束日期"));
    }

    #[test]
    fn manual_form_validates_buy_amount_and_fee() {
        let mut form = ManualFormState::new(
            "000001".to_owned(),
            "测试基金".to_owned(),
            "2026-12-17".to_owned(),
        );
        form.amount = "1000".to_owned();
        form.fee = "10".to_owned();
        let input = form.input_json().expect("valid buy");
        assert_eq!(input["kind"], "buy");
        assert_eq!(input["amount"], 1000.0);

        form.fee = "1000".to_owned();
        assert!(form.input_json().unwrap_err().contains("手续费"));
    }

    #[test]
    fn opening_form_keeps_each_position_entry() {
        let mut form = OpeningFormState::new("000001".to_owned(), "测试基金".to_owned());
        form.rows[0] = OpeningRow {
            shares: "100".to_owned(),
            cost_basis: "120".to_owned(),
            platform: "天天基金".to_owned(),
            note: "首笔".to_owned(),
        };
        form.rows.push(OpeningRow {
            shares: "50".to_owned(),
            cost_basis: "55".to_owned(),
            platform: String::new(),
            note: String::new(),
        });
        let input = form.input_json().expect("valid opening");
        let entries = input["entries"].as_array().expect("entries");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0]["shares"], 100.0);
        assert_eq!(entries[0]["costBasis"], 120.0);
        assert_eq!(entries[1]["platform"], Value::Null);
    }

    #[test]
    fn add_fund_requires_six_digit_code() {
        let mut form = AddFundFormState::new(Some("nasdaq".to_owned()));
        form.code = "51030".to_owned();
        assert!(form.validate_code().unwrap_err().contains("6 位"));
        form.code = "510300".to_owned();
        assert!(form.validate_code().is_ok());
    }

    #[test]
    fn add_fund_builds_plan_or_opening_submission() {
        let fund = sample_fund();
        let mut form = AddFundFormState::new(Some(fund.allocation_key.clone()));
        form.resolved = Some(fund.clone());
        form.plan = Some(PlanFormState::new(&fund));
        form.action = "plan".to_owned();
        let submission = form.submission().expect("plan submission");
        assert_eq!(submission.path, "fund.plan.create");
        assert_eq!(submission.input["fundCode"], "000001");

        let mut opening = OpeningFormState::new(fund.code.clone(), fund.name.clone());
        opening.rows[0].shares = "100".to_owned();
        opening.rows[0].cost_basis = "120".to_owned();
        form.opening = Some(opening);
        form.action = "opening".to_owned();
        let submission = form.submission().expect("opening submission");
        assert_eq!(submission.path, "fund.opening.createMany");
        assert_eq!(submission.input["entries"][0]["shares"], 100.0);
    }
}
