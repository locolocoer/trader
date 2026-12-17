use crate::api::{ApiClient, ApiError};
use crate::config::{Config, ThemeMode};
use crate::forms::{
    AddFundFormState, AddFundSubmission, ConfirmAction, ConfirmState, ManualFormState,
    OpeningFormState, PlanFormState,
};
use crate::models::{
    CashAccount, FundDashboard, FundInfo, FundPlanView, IndicatorExplanation, IndicatorPoint,
    IntradayPayload, MarketHistory, MarketQuotes, SessionUser,
};
use crate::theme::{self, Palette, RichTextExt};
use crate::ui_allocation;
use crate::ui_forms;
use crate::ui_market;
use crate::ui_performance;
use crate::ui_settings;
use crate::update::{self, UpdateEvent};
use crate::widgets;
use eframe::egui::{self, Align2, Context, Key, Margin, RichText, Stroke, Ui, Vec2};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const REPORT_BUGS_URL: &str = "https://github.com/locolocoer/trader/issues";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Page {
    Allocation,
    Performance,
    Market,
    Settings,
}

impl Page {
    pub fn from_key(value: &str) -> Self {
        match value {
            "returns" => Self::Performance,
            "market" => Self::Market,
            "settings" => Self::Settings,
            _ => Self::Allocation,
        }
    }

    pub fn key(self) -> &'static str {
        match self {
            Self::Allocation => "allocation",
            Self::Performance => "returns",
            Self::Market => "market",
            Self::Settings => "settings",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Allocation => "资产配置",
            Self::Performance => "收益分析",
            Self::Market => "行情走势",
            Self::Settings => "设置",
        }
    }

    pub fn icon(self) -> widgets::NavIcon {
        match self {
            Self::Allocation => widgets::NavIcon::Allocation,
            Self::Performance => widgets::NavIcon::Performance,
            Self::Market => widgets::NavIcon::Market,
            Self::Settings => widgets::NavIcon::Settings,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DetailTab {
    None,
    Plans,
    Transactions,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProfitMetric {
    Profit,
    Return,
}

#[derive(Debug)]
pub enum SessionState {
    Checking,
    Guest,
    Authed(SessionUser),
}

#[derive(Debug, Clone)]
pub struct Notice {
    pub text: String,
    pub error: bool,
    pub until: Instant,
}

#[derive(Debug, Clone)]
pub enum ActionKind {
    AddFund {
        code: String,
        category: String,
        tab: DetailTab,
    },
    SetAllocation {
        code: String,
        category: String,
    },
    CreatePlan {
        code: String,
        category: String,
    },
    UpdatePlan {
        code: String,
        category: String,
    },
    TogglePlan {
        code: String,
        category: String,
    },
    DeletePlan {
        code: String,
        category: String,
    },
    ResetPlan {
        code: String,
        category: String,
    },
    AddTransaction {
        code: String,
    },
    CreateOpening {
        code: String,
    },
    DeleteTransaction {
        code: String,
    },
    CalibrateCash,
}

impl ActionKind {
    fn success_text(&self) -> &'static str {
        match self {
            Self::AddFund { .. } => "基金已添加",
            Self::SetAllocation { .. } => "基金归属分类已更新",
            Self::CreatePlan { .. } => "定投计划已创建",
            Self::UpdatePlan { .. } => "定投计划已更新",
            Self::TogglePlan { .. } => "定投计划状态已更新",
            Self::DeletePlan { .. } => "定投计划已删除，历史交易保留",
            Self::ResetPlan { .. } => "定投计划已重置",
            Self::AddTransaction { .. } => "交易记录已保存",
            Self::CreateOpening { .. } => "期初持仓已添加",
            Self::DeleteTransaction { .. } => "交易记录已删除",
            Self::CalibrateCash => "现金余额已校准",
        }
    }
}

#[derive(Debug)]
pub enum AppMsg {
    Session(Result<Option<SessionUser>, ApiError>),
    Login(Result<SessionUser, ApiError>),
    Logout(Result<(), ApiError>),
    Dashboard(Result<FundDashboard, ApiError>),
    Cash(Result<CashAccount, ApiError>),
    Refresh(Result<FundDashboard, ApiError>),
    ResolveFund {
        code: String,
        result: Result<FundInfo, ApiError>,
    },
    Action {
        kind: ActionKind,
        result: Result<Value, ApiError>,
    },
    MarketQuotes(Result<MarketQuotes, ApiError>),
    MarketHistory {
        asset: String,
        mode: String,
        result: Result<MarketHistory, ApiError>,
    },
    MarketIntraday {
        asset: String,
        result: Result<IntradayPayload, ApiError>,
    },
    Update(UpdateEvent),
}

#[derive(Debug, Clone)]
pub enum UpdatePhase {
    Idle,
    Checking,
    UpToDate(String),
    Available(String),
    Downloading {
        version: String,
        downloaded: u64,
        total: u64,
    },
    Downloaded {
        version: String,
        path: PathBuf,
    },
    Error(String),
}

pub struct MarketState {
    pub quotes: Option<Arc<MarketQuotes>>,
    pub quotes_loading: bool,
    pub quotes_error: Option<String>,
    pub last_quotes_at: Option<Instant>,
    pub asset: String,
    pub mode: String,
    pub range: String,
    pub show_ma: bool,
    pub history: Option<Arc<MarketHistory>>,
    pub intraday: Option<Arc<IntradayPayload>>,
    pub indicators: Vec<IndicatorPoint>,
    pub explanation: Option<IndicatorExplanation>,
    pub loading: bool,
    pub error: Option<String>,
    pub last_chart_at: Option<Instant>,
}

impl MarketState {
    fn new(config: &Config) -> Self {
        Self {
            quotes: None,
            quotes_loading: false,
            quotes_error: None,
            last_quotes_at: None,
            asset: config.market_asset.clone(),
            mode: config.market_mode.clone(),
            range: config.market_range.clone(),
            show_ma: config.show_ma,
            history: None,
            intraday: None,
            indicators: Vec::new(),
            explanation: None,
            loading: false,
            error: None,
            last_chart_at: None,
        }
    }
}

pub struct App {
    pub api: ApiClient,
    tx: Sender<AppMsg>,
    rx: Receiver<AppMsg>,
    pub config: Config,
    pub session: SessionState,
    pub page: Page,
    pub theme_mode: ThemeMode,
    pub login_password: String,
    pub login_error: String,
    pub login_busy: bool,
    pub dashboard: Option<Arc<FundDashboard>>,
    pub cash: Option<Arc<CashAccount>>,
    pub data_error: Option<String>,
    pub cash_error: Option<String>,
    pub loading_data: bool,
    pub loading_cash: bool,
    pub refreshing: bool,
    pub notice: Option<Notice>,
    pub last_data_refresh: Instant,
    pub startup: Instant,
    pub logout_busy: bool,
    pub logout_confirm: bool,
    pub expanded: HashSet<String>,
    pub initial_tree_expanded: bool,
    pub pending_tree_scroll: bool,
    pub search: String,
    pub selected_fund: String,
    pub cash_selected: bool,
    pub detail_tab: DetailTab,
    pub cash_input: String,
    pub cash_form_error: String,
    pub cash_form_notice: String,
    pub plan_form: Option<PlanFormState>,
    pub manual_form: Option<ManualFormState>,
    pub opening_form: Option<OpeningFormState>,
    pub add_fund_form: Option<AddFundFormState>,
    pub confirm: Option<ConfirmState>,
    pub action_pending: Option<ActionKind>,
    pub total_metric: ProfitMetric,
    pub fund_metric: ProfitMetric,
    pub market: MarketState,
    pub update: UpdatePhase,
    pub update_in_flight: bool,
    pub last_update_check: Option<Instant>,
    pub debug_view: Option<String>,
    pub debug_view_applied: bool,
    pub screenshot_path: Option<PathBuf>,
    pub screenshot_after: Instant,
    pub screenshot_requested: bool,
    pub screenshot_exit: bool,
}

impl App {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        theme::install_fonts(&cc.egui_ctx);
        theme::install_style(&cc.egui_ctx);
        let config = Config::load();
        let theme_mode = config.theme;
        theme::apply_theme(&cc.egui_ctx, theme_mode);
        let api = ApiClient::from_env();
        api.set_session_cookie(config.cookie.clone());
        let checking = config.cookie.is_some();
        let (tx, rx) = mpsc::channel();
        let screenshot_path = std::env::var("ND_SCREENSHOT_TO")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map(PathBuf::from);
        let screenshot_delay_ms = std::env::var("ND_SCREENSHOT_DELAY_MS")
            .ok()
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(4000);
        let debug_view = std::env::var("ND_TEST_VIEW")
            .ok()
            .filter(|value| !value.trim().is_empty());
        let mut app = Self {
            api,
            tx,
            rx,
            session: if checking {
                SessionState::Checking
            } else {
                SessionState::Guest
            },
            page: Page::from_key(&config.page),
            theme_mode,
            login_password: String::new(),
            login_error: String::new(),
            login_busy: false,
            dashboard: None,
            cash: None,
            data_error: None,
            cash_error: None,
            loading_data: false,
            loading_cash: false,
            refreshing: false,
            notice: None,
            last_data_refresh: Instant::now(),
            startup: Instant::now(),
            logout_busy: false,
            logout_confirm: false,
            expanded: HashSet::new(),
            initial_tree_expanded: false,
            pending_tree_scroll: false,
            search: String::new(),
            selected_fund: config.selected_fund.clone(),
            cash_selected: false,
            detail_tab: DetailTab::None,
            cash_input: String::new(),
            cash_form_error: String::new(),
            cash_form_notice: String::new(),
            plan_form: None,
            manual_form: None,
            opening_form: None,
            add_fund_form: None,
            confirm: None,
            action_pending: None,
            total_metric: ProfitMetric::Profit,
            fund_metric: ProfitMetric::Profit,
            market: MarketState::new(&config),
            update: UpdatePhase::Idle,
            update_in_flight: false,
            last_update_check: None,
            debug_view,
            debug_view_applied: false,
            screenshot_path,
            screenshot_after: Instant::now() + Duration::from_millis(screenshot_delay_ms),
            screenshot_requested: false,
            screenshot_exit: std::env::var("ND_SCREENSHOT_EXIT")
                .map(|value| value == "1")
                .unwrap_or(false),
            config,
        };
        if checking {
            app.start_session_check(&cc.egui_ctx);
        }
        app
    }

    fn spawn<F>(&self, ctx: &Context, task: F)
    where
        F: FnOnce(&ApiClient) -> AppMsg + Send + 'static,
    {
        let api = self.api.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let message = task(&api);
            let _ = tx.send(message);
            ctx.request_repaint();
        });
    }

    fn save_config(&mut self) {
        self.config.cookie = self.api.session_cookie();
        self.config.page = self.page.key().to_owned();
        self.config.selected_fund = self.selected_fund.clone();
        self.config.theme = self.theme_mode;
        self.config.market_asset = self.market.asset.clone();
        self.config.market_range = self.market.range.clone();
        self.config.market_mode = self.market.mode.clone();
        self.config.show_ma = self.market.show_ma;
        if let Err(error) = self.config.save() {
            self.set_notice(format!("保存配置失败：{error}"), true);
        }
    }

    pub fn set_notice(&mut self, text: impl Into<String>, error: bool) {
        self.notice = Some(Notice {
            text: text.into(),
            error,
            until: Instant::now() + Duration::from_secs(7),
        });
    }

    pub fn is_authed(&self) -> bool {
        matches!(self.session, SessionState::Authed(_))
    }

    pub fn user(&self) -> Option<&SessionUser> {
        match &self.session {
            SessionState::Authed(user) => Some(user),
            _ => None,
        }
    }

    pub fn palette(&self, ctx: &Context) -> Palette {
        theme::palette(ctx, self.theme_mode)
    }

    fn start_session_check(&mut self, ctx: &Context) {
        if self.api.session_cookie().is_none() {
            self.session = SessionState::Guest;
            return;
        }
        self.spawn(ctx, |api| AppMsg::Session(api.session()));
    }

    pub fn start_login(&mut self, ctx: &Context) {
        if self.login_busy {
            return;
        }
        let password = self.login_password.trim().to_owned();
        if password.is_empty() {
            self.login_error = "请输入访问口令".to_owned();
            return;
        }
        self.login_busy = true;
        self.login_error.clear();
        let api = self.api.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = api.login(&password);
            let _ = tx.send(AppMsg::Login(result));
            ctx.request_repaint();
        });
    }

    pub fn start_logout(&mut self, ctx: &Context) {
        if self.logout_busy {
            return;
        }
        self.logout_busy = true;
        self.logout_confirm = false;
        self.spawn(ctx, |api| AppMsg::Logout(api.logout()));
    }

    fn start_load_data(&mut self, ctx: &Context) {
        if !self.is_authed() {
            return;
        }
        self.loading_data = true;
        self.loading_cash = true;
        self.data_error = None;
        self.cash_error = None;
        self.last_data_refresh = Instant::now();
        self.spawn(ctx, |api| AppMsg::Dashboard(api.get_dashboard()));
        self.spawn(ctx, |api| AppMsg::Cash(api.get_cash()));
    }

    pub fn start_refresh(&mut self, ctx: &Context) {
        if self.refreshing || !self.is_authed() {
            return;
        }
        self.refreshing = true;
        self.notice = None;
        self.spawn(ctx, |api| AppMsg::Refresh(api.refresh_funds()));
    }

    pub fn start_action(&mut self, ctx: &Context, kind: ActionKind, path: &str, input: Value) {
        if self.action_pending.is_some() || !self.is_authed() {
            return;
        }
        self.action_pending = Some(kind.clone());
        self.notice = None;
        let path = path.to_owned();
        let api = self.api.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = api.mutate(&path, input);
            let _ = tx.send(AppMsg::Action { kind, result });
            ctx.request_repaint();
        });
    }

    pub fn start_add_fund_action(
        &mut self,
        ctx: &Context,
        code: String,
        category: String,
        current_category: String,
        tab: DetailTab,
        submission: AddFundSubmission,
    ) {
        if self.action_pending.is_some() || !self.is_authed() {
            return;
        }
        let kind = ActionKind::AddFund {
            code: code.clone(),
            category: category.clone(),
            tab,
        };
        self.action_pending = Some(kind.clone());
        self.notice = None;
        let path = submission.path;
        let input = submission.input;
        let api = self.api.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = (|| -> Result<Value, ApiError> {
                if current_category != category {
                    api.mutate(
                        "fund.setAllocation",
                        json!({ "code": code, "allocationKey": category }),
                    )?;
                }
                api.mutate(path, input)
            })();
            let _ = tx.send(AppMsg::Action { kind, result });
            ctx.request_repaint();
        });
    }

    pub fn start_resolve_fund(&mut self, ctx: &Context) {
        let Some(form) = self.add_fund_form.as_mut() else {
            return;
        };
        if form.resolving {
            return;
        }
        if let Err(error) = form.validate_code() {
            form.error = error;
            return;
        }
        let code = form.code.trim().to_owned();
        form.error.clear();
        form.resolving = true;
        let api = self.api.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = api.resolve_fund(&code);
            let _ = tx.send(AppMsg::ResolveFund { code, result });
            ctx.request_repaint();
        });
    }

    #[allow(clippy::too_many_arguments)]
    pub fn start_plan_action(
        &mut self,
        ctx: &Context,
        code: String,
        category: String,
        current_category: String,
        editing_id: Option<i64>,
        path: &'static str,
        input: Value,
    ) {
        if self.action_pending.is_some() || !self.is_authed() {
            return;
        }
        let kind = match editing_id {
            Some(_) => ActionKind::UpdatePlan {
                code: code.clone(),
                category: category.clone(),
            },
            None => ActionKind::CreatePlan {
                code: code.clone(),
                category: category.clone(),
            },
        };
        self.action_pending = Some(kind.clone());
        self.notice = None;
        let api = self.api.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = (|| -> Result<Value, ApiError> {
                if current_category != category {
                    api.mutate(
                        "fund.setAllocation",
                        json!({ "code": code, "allocationKey": category }),
                    )?;
                }
                api.mutate(path, input)
            })();
            let _ = tx.send(AppMsg::Action { kind, result });
            ctx.request_repaint();
        });
    }

    pub fn open_add_fund_form(&mut self, initial_category: Option<String>) {
        self.plan_form = None;
        self.manual_form = None;
        self.opening_form = None;
        self.confirm = None;
        self.add_fund_form = Some(AddFundFormState::new(initial_category));
    }

    pub fn open_plan_form(&mut self, fund: &FundInfo, plan: Option<&FundPlanView>, category: &str) {
        self.add_fund_form = None;
        self.manual_form = None;
        self.opening_form = None;
        self.confirm = None;
        self.plan_form = Some(match plan {
            Some(plan) => PlanFormState::from_plan(plan, category),
            None => PlanFormState::new(fund),
        });
    }

    pub fn open_manual_form(&mut self, fund: &FundInfo, default_date: Option<String>) {
        self.add_fund_form = None;
        self.plan_form = None;
        self.opening_form = None;
        self.confirm = None;
        self.manual_form = Some(ManualFormState::new(
            fund.code.clone(),
            fund.name.clone(),
            default_date.unwrap_or_else(crate::forms::today_string),
        ));
    }

    pub fn open_opening_form(&mut self, fund: &FundInfo) {
        self.add_fund_form = None;
        self.plan_form = None;
        self.manual_form = None;
        self.confirm = None;
        self.opening_form = Some(OpeningFormState::new(fund.code.clone(), fund.name.clone()));
    }

    pub fn ask_confirm(&mut self, confirm: ConfirmState) {
        self.add_fund_form = None;
        self.plan_form = None;
        self.manual_form = None;
        self.opening_form = None;
        self.confirm = Some(confirm);
    }

    pub fn toggle_plan(&mut self, ctx: &Context, plan: &FundPlanView, category: &str) {
        let input = plan_input_from_view(plan, Some(!plan.enabled));
        self.start_action(
            ctx,
            ActionKind::TogglePlan {
                code: plan.fund_code.clone(),
                category: category.to_owned(),
            },
            "fund.plan.update",
            json!({ "id": plan.id, "plan": input }),
        );
    }

    pub fn start_market_quotes(&mut self, ctx: &Context) {
        if self.market.quotes_loading || !self.is_authed() {
            return;
        }
        self.market.quotes_loading = true;
        self.market.last_quotes_at = Some(Instant::now());
        self.spawn(ctx, |api| AppMsg::MarketQuotes(api.get_market_quotes()));
    }

    pub fn start_market_chart(&mut self, ctx: &Context) {
        if self.market.loading || !self.is_authed() {
            return;
        }
        self.market.loading = true;
        self.market.error = None;
        self.market.last_chart_at = Some(Instant::now());
        let asset = self.market.asset.clone();
        let mode = self.market.mode.clone();
        if mode == "intraday" {
            let api = self.api.clone();
            let tx = self.tx.clone();
            let ctx = ctx.clone();
            let asset_for_result = asset.clone();
            std::thread::spawn(move || {
                let result = api.get_market_intraday(&asset);
                let _ = tx.send(AppMsg::MarketIntraday {
                    asset: asset_for_result,
                    result,
                });
                ctx.request_repaint();
            });
        } else {
            let api = self.api.clone();
            let tx = self.tx.clone();
            let ctx = ctx.clone();
            std::thread::spawn(move || {
                let result = api.get_market_history(&asset);
                let _ = tx.send(AppMsg::MarketHistory {
                    asset,
                    mode,
                    result,
                });
                ctx.request_repaint();
            });
        }
    }

    pub fn set_market_asset(&mut self, ctx: &Context, asset: &str) {
        if self.market.asset == asset {
            return;
        }
        let can_intraday = matches!(asset, "csi300" | "nasdaq" | "sp500" | "dividend");
        self.market.asset = asset.to_owned();
        if !can_intraday {
            self.market.mode = "daily".to_owned();
        }
        self.reset_market_chart();
        self.save_config();
        self.start_market_chart(ctx);
    }

    pub fn set_market_mode(&mut self, ctx: &Context, mode: &str) {
        if self.market.mode == mode || !self.is_authed() {
            return;
        }
        self.market.mode = mode.to_owned();
        self.reset_market_chart();
        self.save_config();
        self.start_market_chart(ctx);
    }

    pub fn set_market_range(&mut self, range: &str) {
        self.market.range = range.to_owned();
        self.save_config();
    }

    pub fn set_market_show_ma(&mut self, show: bool) {
        self.market.show_ma = show;
        self.save_config();
    }

    pub fn refresh_market(&mut self, ctx: &Context) {
        self.market.quotes_loading = false;
        self.market.last_quotes_at = None;
        self.start_market_quotes(ctx);
        self.market.loading = false;
        self.start_market_chart(ctx);
    }

    fn reset_market_chart(&mut self) {
        self.market.history = None;
        self.market.intraday = None;
        self.market.indicators.clear();
        self.market.explanation = None;
        self.market.error = None;
        self.market.loading = false;
        self.market.last_chart_at = None;
    }

    pub fn start_update_check(&mut self, ctx: &Context) {
        if self.update_in_flight {
            return;
        }
        self.update_in_flight = true;
        self.last_update_check = Some(Instant::now());
        self.update = UpdatePhase::Checking;
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            update::check_and_download(update::current_version(), &mut |event| {
                let _ = tx.send(AppMsg::Update(event));
                ctx.request_repaint();
            });
        });
    }

    pub fn install_downloaded_update(&mut self, ctx: &Context) {
        let UpdatePhase::Downloaded { path, .. } = &self.update else {
            return;
        };
        match update::install_update(path) {
            Ok(()) => {
                ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            }
            Err(error) => {
                self.update = UpdatePhase::Error(error);
            }
        }
    }

    pub fn set_theme_mode(&mut self, ctx: &Context, mode: ThemeMode) {
        self.theme_mode = mode;
        self.config.theme = mode;
        theme::apply_theme(ctx, mode);
        self.save_config();
    }

    pub fn select_fund(&mut self, code: &str, category: Option<&str>) {
        self.selected_fund = code.to_owned();
        self.cash_selected = false;
        self.detail_tab = DetailTab::None;
        if let Some(category) = category {
            self.expanded.insert(category.to_owned());
        }
        self.save_config();
    }

    pub fn select_cash(&mut self) {
        self.cash_selected = true;
        self.detail_tab = DetailTab::None;
        if self.cash_input.is_empty() {
            if let Some(cash) = &self.cash {
                self.cash_input = cash.balance.to_string();
            }
        }
        self.cash_form_error.clear();
        self.cash_form_notice.clear();
    }

    pub fn navigate(&mut self, page: Page) {
        if self.page == page {
            return;
        }
        self.page = page;
        self.save_config();
    }

    fn ensure_dashboard_selection(&mut self) {
        let Some(dashboard) = self.dashboard.clone() else {
            return;
        };
        let exists = dashboard
            .funds
            .iter()
            .any(|fund| fund.code == self.selected_fund)
            || dashboard
                .positions
                .iter()
                .any(|position| position.code == self.selected_fund);
        if !exists {
            self.selected_fund = dashboard
                .positions
                .first()
                .map(|position| position.code.clone())
                .or_else(|| dashboard.funds.first().map(|fund| fund.code.clone()))
                .unwrap_or_default();
            self.save_config();
        }
        if !self.initial_tree_expanded {
            if let Some(position) = dashboard
                .positions
                .iter()
                .find(|position| position.code == self.selected_fund)
            {
                self.expanded.insert(position.allocation_key.clone());
                self.pending_tree_scroll = true;
            }
            self.initial_tree_expanded = true;
        }
    }

    fn apply_debug_view(&mut self) {
        if self.debug_view_applied {
            return;
        }
        let Some(view) = self.debug_view.clone() else {
            return;
        };
        let Some(dashboard) = self.dashboard.clone() else {
            return;
        };
        let Some(fund) = dashboard
            .funds
            .iter()
            .find(|fund| fund.code == self.selected_fund)
        else {
            return;
        };
        let position = dashboard
            .positions
            .iter()
            .find(|position| position.code == fund.code);
        match view.as_str() {
            "cash" => self.select_cash(),
            "plan" => self.detail_tab = DetailTab::Plans,
            "transactions" => self.detail_tab = DetailTab::Transactions,
            "plan-form" => {
                if let Some(position) = position {
                    self.open_plan_form(fund, None, &position.allocation_key);
                }
            }
            "manual" => {
                self.open_manual_form(
                    fund,
                    Some(
                        position
                            .map(|position| position.nav_date.clone())
                            .unwrap_or_else(crate::forms::today_string),
                    ),
                );
            }
            "opening" => self.open_opening_form(fund),
            "add-fund" => self.open_add_fund_form(None),
            "add-fund-ready" | "add-fund-opening" => {
                self.open_add_fund_form(None);
                if let Some(form) = self.add_fund_form.as_mut() {
                    form.code = fund.code.clone();
                    form.resolved = Some(fund.clone());
                    form.allocation = position
                        .map(|position| position.allocation_key.clone())
                        .unwrap_or_else(|| fund.allocation_key.clone());
                    let mut plan = PlanFormState::new(fund);
                    plan.category = form.allocation.clone();
                    form.plan = Some(plan);
                    form.opening =
                        Some(OpeningFormState::new(fund.code.clone(), fund.name.clone()));
                    if view == "add-fund-opening" {
                        form.action = "opening".to_owned();
                    }
                }
            }
            "confirm" => {
                if let Some(plan) = dashboard
                    .plans
                    .iter()
                    .find(|plan| plan.fund_code == fund.code)
                {
                    self.ask_confirm(ConfirmState {
                        title: "删除定投计划".to_owned(),
                        description: format!(
                            "删除「{}」的定投计划？已生成的历史交易会保留，尚未确认份额的定投会取消并退回现金，之后不会再自动执行。",
                            fund.name
                        ),
                        confirm_label: "删除".to_owned(),
                        action: ConfirmAction::DeletePlan {
                            id: plan.id,
                            code: fund.code.clone(),
                            category: position
                                .map(|position| position.allocation_key.clone())
                                .unwrap_or_default(),
                        },
                    });
                }
            }
            _ => {}
        }
        self.debug_view_applied = true;
    }

    fn handle_message(&mut self, ctx: &Context, message: AppMsg) {
        match message {
            AppMsg::Session(result) => match result {
                Ok(Some(user)) => {
                    self.session = SessionState::Authed(user);
                    self.login_busy = false;
                    self.login_error.clear();
                    self.save_config();
                    self.start_load_data(ctx);
                }
                Ok(None) => {
                    self.session = SessionState::Guest;
                    self.config.cookie = None;
                    self.save_config();
                }
                Err(error) => {
                    self.session = SessionState::Guest;
                    self.login_error = format!("读取账户失败：{error}");
                }
            },
            AppMsg::Login(result) => {
                self.login_busy = false;
                match result {
                    Ok(user) => {
                        self.login_password.clear();
                        self.login_error.clear();
                        self.session = SessionState::Authed(user);
                        self.save_config();
                        self.start_load_data(ctx);
                    }
                    Err(error) => {
                        self.login_error = error.message;
                    }
                }
            }
            AppMsg::Logout(result) => {
                self.logout_busy = false;
                if let Err(error) = result {
                    self.set_notice(format!("服务端退出失败，已清除本地登录：{error}"), true);
                }
                self.session = SessionState::Guest;
                self.dashboard = None;
                self.cash = None;
                self.config.cookie = None;
                self.save_config();
            }
            AppMsg::Dashboard(result) => {
                self.loading_data = false;
                match result {
                    Ok(dashboard) => {
                        self.dashboard = Some(Arc::new(dashboard));
                        self.data_error = None;
                        self.last_data_refresh = Instant::now();
                        self.ensure_dashboard_selection();
                        self.apply_debug_view();
                    }
                    Err(error) => {
                        self.data_error = Some(error.message);
                    }
                }
            }
            AppMsg::Cash(result) => {
                self.loading_cash = false;
                match result {
                    Ok(cash) => {
                        if self.cash_input.trim().is_empty() {
                            self.cash_input = cash.balance.to_string();
                        }
                        self.cash = Some(Arc::new(cash));
                        self.cash_error = None;
                    }
                    Err(error) => {
                        self.cash_error = Some(error.message);
                    }
                }
            }
            AppMsg::Refresh(result) => {
                self.refreshing = false;
                match result {
                    Ok(dashboard) => {
                        self.dashboard = Some(Arc::new(dashboard));
                        self.data_error = None;
                        self.last_data_refresh = Instant::now();
                        self.ensure_dashboard_selection();
                        self.set_notice("已刷新净值并执行到期计划", false);
                        self.spawn(ctx, |api| AppMsg::Cash(api.get_cash()));
                    }
                    Err(error) => {
                        self.set_notice(format!("刷新失败：{error}"), true);
                    }
                }
            }
            AppMsg::ResolveFund { code, result } => {
                if let Some(form) = self.add_fund_form.as_mut() {
                    if form.code.trim() == code {
                        form.resolving = false;
                        match result {
                            Ok(fund) => {
                                if form.allocation.is_empty() {
                                    form.allocation = form
                                        .initial_category
                                        .clone()
                                        .unwrap_or_else(|| fund.allocation_key.clone());
                                }
                                form.error.clear();
                                if form.plan.is_none() {
                                    let mut plan = PlanFormState::new(&fund);
                                    plan.category = form.allocation.clone();
                                    form.plan = Some(plan);
                                }
                                if form.opening.is_none() {
                                    form.opening = Some(crate::forms::OpeningFormState::new(
                                        fund.code.clone(),
                                        fund.name.clone(),
                                    ));
                                }
                                form.resolved = Some(fund);
                            }
                            Err(error) => {
                                form.error = error.message;
                                form.resolved = None;
                            }
                        }
                    }
                }
            }
            AppMsg::Action { kind, result } => {
                self.action_pending = None;
                match result {
                    Ok(_) => {
                        self.on_action_success(ctx, &kind);
                    }
                    Err(error) => {
                        self.on_action_error(&kind, &error.message);
                    }
                }
            }
            AppMsg::MarketQuotes(result) => {
                self.market.quotes_loading = false;
                match result {
                    Ok(quotes) => {
                        self.market.quotes = Some(Arc::new(quotes));
                        self.market.quotes_error = None;
                    }
                    Err(error) => {
                        self.market.quotes_error = Some(error.message);
                    }
                }
            }
            AppMsg::MarketHistory {
                asset,
                mode,
                result,
            } => {
                if asset == self.market.asset && mode == self.market.mode {
                    self.market.loading = false;
                    match result {
                        Ok(history) => {
                            self.market.indicators =
                                crate::indicators::calculate_indicators(&history.history);
                            self.market.explanation = Some(crate::indicators::explain_indicators(
                                &self.market.indicators,
                            ));
                            self.market.history = Some(Arc::new(history));
                            self.market.error = None;
                        }
                        Err(error) => {
                            self.market.error = Some(error.message);
                        }
                    }
                }
            }
            AppMsg::MarketIntraday { asset, result } => {
                if asset == self.market.asset && self.market.mode == "intraday" {
                    self.market.loading = false;
                    match result {
                        Ok(intraday) => {
                            self.market.intraday = Some(Arc::new(intraday));
                            self.market.error = None;
                        }
                        Err(error) => {
                            self.market.error = Some(error.message);
                        }
                    }
                }
            }
            AppMsg::Update(event) => match event {
                UpdateEvent::Checking => {
                    self.update_in_flight = true;
                    self.update = UpdatePhase::Checking;
                }
                UpdateEvent::UpToDate { version } => {
                    self.update_in_flight = false;
                    self.update = UpdatePhase::UpToDate(
                        version.unwrap_or_else(|| update::current_version().to_owned()),
                    );
                }
                UpdateEvent::Available { version } => {
                    self.update = UpdatePhase::Available(version);
                }
                UpdateEvent::Downloading {
                    version,
                    downloaded,
                    total,
                } => {
                    self.update = UpdatePhase::Downloading {
                        version,
                        downloaded,
                        total,
                    };
                }
                UpdateEvent::Downloaded { version, path } => {
                    self.update_in_flight = false;
                    self.update = UpdatePhase::Downloaded { version, path };
                }
                UpdateEvent::Error(error) => {
                    self.update_in_flight = false;
                    self.update = UpdatePhase::Error(error);
                }
            },
        }
    }

    fn on_action_success(&mut self, ctx: &Context, kind: &ActionKind) {
        let mut select_category = None;
        let mut select_code = None;
        let mut selected_tab = None;
        match kind {
            ActionKind::AddFund {
                code,
                category,
                tab,
            } => {
                self.add_fund_form = None;
                select_code = Some(code.clone());
                select_category = Some(category.clone());
                selected_tab = Some(*tab);
            }
            ActionKind::SetAllocation { code, category } => {
                select_code = Some(code.clone());
                select_category = Some(category.clone());
            }
            ActionKind::CreatePlan { code, category }
            | ActionKind::UpdatePlan { code, category } => {
                self.plan_form = None;
                select_code = Some(code.clone());
                select_category = Some(category.clone());
                selected_tab = Some(DetailTab::Plans);
            }
            ActionKind::TogglePlan { code, category } => {
                select_code = Some(code.clone());
                select_category = Some(category.clone());
            }
            ActionKind::DeletePlan { code, category } => {
                self.confirm = None;
                select_code = Some(code.clone());
                select_category = Some(category.clone());
            }
            ActionKind::ResetPlan { code, category } => {
                self.confirm = None;
                select_code = Some(code.clone());
                select_category = Some(category.clone());
                selected_tab = Some(DetailTab::Plans);
            }
            ActionKind::AddTransaction { code } | ActionKind::CreateOpening { code } => {
                self.manual_form = None;
                self.opening_form = None;
                select_code = Some(code.clone());
                selected_tab = Some(DetailTab::Transactions);
            }
            ActionKind::DeleteTransaction { code } => {
                self.confirm = None;
                select_code = Some(code.clone());
            }
            ActionKind::CalibrateCash => {
                self.cash_form_notice = "现金余额已校准".to_owned();
                self.cash_form_error.clear();
            }
        }
        self.set_notice(kind.success_text(), false);
        if let Some(code) = select_code {
            self.select_fund(&code, select_category.as_deref());
        }
        if let Some(tab) = selected_tab {
            self.detail_tab = tab;
        }
        self.start_load_data(ctx);
    }

    fn on_action_error(&mut self, kind: &ActionKind, message: &str) {
        match kind {
            ActionKind::AddFund { .. } => {
                if let Some(form) = self.add_fund_form.as_mut() {
                    form.error = message.to_owned();
                }
            }
            ActionKind::CreatePlan { .. } | ActionKind::UpdatePlan { .. } => {
                if let Some(form) = self.plan_form.as_mut() {
                    form.error = message.to_owned();
                }
            }
            ActionKind::AddTransaction { .. } => {
                if let Some(form) = self.manual_form.as_mut() {
                    form.error = message.to_owned();
                }
            }
            ActionKind::CreateOpening { .. } => {
                if let Some(form) = self.opening_form.as_mut() {
                    form.error = message.to_owned();
                }
            }
            ActionKind::CalibrateCash => {
                self.cash_form_error = message.to_owned();
                self.cash_form_notice.clear();
            }
            ActionKind::DeletePlan { .. }
            | ActionKind::ResetPlan { .. }
            | ActionKind::DeleteTransaction { .. } => {
                self.confirm = None;
                self.set_notice(message.to_owned(), true);
            }
            _ => {
                self.set_notice(message.to_owned(), true);
            }
        }
    }

    fn tick(&mut self, ctx: &Context) {
        if let Some(notice) = &self.notice {
            if Instant::now() >= notice.until {
                self.notice = None;
            }
        }
        if !self.is_authed() {
            return;
        }
        if self.last_data_refresh.elapsed() >= Duration::from_secs(60)
            && !self.loading_data
            && !self.refreshing
            && self.action_pending.is_none()
        {
            self.start_load_data(ctx);
        }
        if self.page == Page::Market {
            let quotes_due = self.market.quotes.is_none()
                || self
                    .market
                    .last_quotes_at
                    .map(|time| time.elapsed() >= Duration::from_secs(60))
                    .unwrap_or(true);
            if quotes_due && !self.market.quotes_loading {
                self.start_market_quotes(ctx);
            }
            let has_chart = if self.market.mode == "intraday" {
                self.market.intraday.is_some()
            } else {
                self.market.history.is_some()
            };
            let chart_due = !has_chart
                || (self.market.mode == "intraday"
                    && self
                        .market
                        .last_chart_at
                        .map(|time| time.elapsed() >= Duration::from_secs(15))
                        .unwrap_or(true));
            if chart_due && !self.market.loading {
                self.start_market_chart(ctx);
            }
        }
        if self.update_in_flight {
            // An update check/download is already running.
        } else if self.last_update_check.is_none() {
            if self.startup.elapsed() > Duration::from_secs(5) {
                self.start_update_check(ctx);
            }
        } else if self
            .last_update_check
            .map(|time| time.elapsed() >= Duration::from_secs(6 * 60 * 60))
            .unwrap_or(false)
        {
            self.start_update_check(ctx);
        }
    }

    fn render_login(&mut self, ui: &mut Ui, ctx: &Context, palette: Palette) {
        egui::CentralPanel::default()
            .frame(egui::Frame::NONE.fill(palette.bg))
            .show(ui, |ui| {
                ui.allocate_space(ui.available_size());
            });
        let mut submit = false;
        egui::Area::new(egui::Id::unique("login_card_area"))
            .anchor(Align2::CENTER_CENTER, Vec2::ZERO)
            .order(egui::Order::Foreground)
            .show(ctx, |ui| {
                widgets::login_frame(palette).show(ui, |ui| {
                    ui.set_width(380.0);
                    ui.vertical_centered(|ui| {
                        ui.add_space(4.0);
                        widgets::brand_mark(ui, palette, 66.0, 18.0);
                        ui.add_space(10.0);
                        ui.add(egui::Label::new(
                            RichText::new("FUND LEDGER · DCA")
                                .size(11.0)
                                .semibold()
                                .color(palette.accent)
                                .extra_letter_spacing(1.8),
                        ));
                        ui.add_space(3.0);
                        ui.add(
                            egui::Label::new(
                                RichText::new("多资产定投监控台")
                                    .size(25.0)
                                    .semibold()
                                    .color(palette.text)
                                    .extra_letter_spacing(-0.4),
                            )
                            .wrap(),
                        );
                        ui.add_space(6.0);
                        ui.add(
                            egui::Label::new(
                                RichText::new("按现有资产配置分类管理每只基金；净值、收益、定投计划和交易流水都记在基金自己的账上。")
                                    .size(13.5)
                                    .color(palette.text_secondary)
                                    .line_height(Some(23.0)),
                            )
                            .wrap(),
                        );
                    });
                    ui.add_space(18.0);
                    widgets::field_label(ui, palette, "访问口令");
                    let input = ui.add(
                        egui::TextEdit::singleline(&mut self.login_password)
                            .password(true)
                            .hint_text("请输入网站访问口令")
                            .desired_width(f32::INFINITY)
                            .min_size(Vec2::new(0.0, 44.0))
                            .margin(Margin::symmetric(12, 10)),
                    );
                    if !self.login_error.is_empty() {
                        ui.add_space(4.0);
                        widgets::field_error(ui, palette, &self.login_error);
                    }
                    ui.add_space(10.0);
                    if self.login_busy {
                        ui.horizontal(|ui| {
                            ui.spinner();
                            ui.label(
                                RichText::new("正在登录…")
                                    .size(13.0)
                                    .color(palette.text_secondary),
                            );
                        });
                    } else {
                        let button = ui.add_sized(
                            Vec2::new(ui.available_width(), 44.0),
                            egui::Button::new(
                                RichText::new("进入账本")
                                    .size(14.0)
                                    .semibold()
                                    .color(egui::Color32::WHITE),
                            )
                            .fill(palette.accent_strong)
                            .stroke(Stroke::NONE)
                            .corner_radius(egui::CornerRadius::same(9)),
                        );
                        if button.clicked()
                            || (input.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)))
                        {
                            submit = true;
                        }
                    }
                    ui.add_space(18.0);
                    ui.separator();
                    ui.add_space(14.0);
                    ui.add(
                        egui::Label::new(
                            RichText::new("Web 与桌面端共用同一份基金账户数据 · 自动净值与定投记账")
                                .size(11.5)
                                .color(palette.text_muted)
                                .line_height(Some(19.5)),
                        )
                        .wrap(),
                    );
                });
            });
        if submit {
            self.start_login(ctx);
        }
    }

    fn render_sidebar(&mut self, ui: &mut Ui, palette: Palette) {
        let sidebar_frame = egui::Frame::NONE
            .fill(palette.sidebar_bg)
            .stroke(Stroke::new(1.0, palette.border))
            .inner_margin(Margin {
                left: 14,
                right: 14,
                top: 22,
                bottom: 18,
            });
        egui::Panel::left("sidebar")
            .resizable(false)
            .default_size(232.0)
            .frame(sidebar_frame)
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    widgets::brand_mark(ui, palette, 32.0, 10.0);
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 2.0;
                        ui.label(
                            RichText::new("多资产定投")
                                .size(14.0)
                                .semibold()
                                .color(palette.text),
                        );
                        ui.label(
                            RichText::new("基金账本 · 定投计划")
                                .size(11.0)
                                .color(palette.text_muted),
                        );
                    });
                });
                ui.add_space(14.0);
                ui.horizontal(|ui| {
                    ui.add_space(10.0);
                    ui.label(
                        RichText::new("资产管理")
                            .size(11.0)
                            .semibold()
                            .color(palette.text_muted)
                            .extra_letter_spacing(1.5),
                    );
                });
                ui.add_space(4.0);
                ui.scope(|ui| {
                    ui.spacing_mut().item_spacing.y = 4.0;
                    for page in [
                        Page::Allocation,
                        Page::Performance,
                        Page::Market,
                        Page::Settings,
                    ] {
                        let active = self.page == page;
                        if widgets::nav_item(ui, palette, page.label(), page.icon(), active)
                            .clicked()
                        {
                            self.navigate(page);
                        }
                    }
                });
                let remaining = ui.available_height();
                if remaining > 104.0 {
                    ui.add_space(remaining - 104.0);
                }
                ui.add_space(8.0);
                egui::Frame::NONE
                    .fill(palette.panel_soft)
                    .stroke(Stroke::new(1.0, palette.border))
                    .corner_radius(egui::CornerRadius::same(10))
                    .inner_margin(Margin::symmetric(10, 9))
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.horizontal(|ui| {
                            let (dot_rect, _) =
                                ui.allocate_exact_size(Vec2::splat(14.0), egui::Sense::hover());
                            ui.painter().circle_filled(
                                dot_rect.center(),
                                6.0,
                                palette.positive_soft,
                            );
                            ui.painter()
                                .circle_filled(dot_rect.center(), 3.5, palette.positive);
                            ui.vertical(|ui| {
                                ui.spacing_mut().item_spacing.y = 1.0;
                                ui.label(
                                    RichText::new("已连接云端")
                                        .size(12.0)
                                        .semibold()
                                        .color(palette.text),
                                );
                                ui.label(
                                    RichText::new(
                                        self.user()
                                            .map(SessionUser::display_name)
                                            .unwrap_or_else(|| "已登录".to_owned()),
                                    )
                                    .size(11.0)
                                    .color(palette.text_muted),
                                );
                            });
                        });
                    });
                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    ui.add_space(6.0);
                    ui.label(
                        RichText::new(format!("版本 {}", update::current_version()))
                            .size(11.0)
                            .color(palette.text_muted),
                    );
                });
            });
    }

    fn render_authed(&mut self, ui: &mut Ui, palette: Palette) {
        self.render_sidebar(ui, palette);
        let central_frame = egui::Frame::NONE.fill(palette.bg);
        egui::CentralPanel::default()
            .frame(central_frame)
            .show(ui, |ui| {
                egui::ScrollArea::vertical()
                    .id_salt("main_scroll")
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        egui::Frame::NONE
                            .inner_margin(Margin {
                                left: 32,
                                right: 32,
                                top: 28,
                                bottom: 44,
                            })
                            .show(ui, |ui| match self.page {
                                Page::Allocation => ui_allocation::render(self, ui, palette),
                                Page::Performance => ui_performance::render(self, ui, palette),
                                Page::Market => ui_market::render(self, ui, palette),
                                Page::Settings => ui_settings::render(self, ui, palette),
                            });
                    });
            });
        ui_forms::render_modals(self, ui.ctx(), palette);
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        while let Ok(message) = self.rx.try_recv() {
            self.handle_message(&ctx, message);
        }
        self.tick(&ctx);
        let palette = self.palette(&ctx);
        match &self.session {
            SessionState::Checking => {
                egui::CentralPanel::default()
                    .frame(egui::Frame::NONE.fill(palette.bg))
                    .show(ui, |ui| {
                        ui.vertical_centered(|ui| {
                            ui.add_space(ui.available_height() * 0.42);
                            ui.spinner();
                            ui.add_space(6.0);
                            ui.label(
                                RichText::new("正在读取账户…")
                                    .size(13.0)
                                    .color(palette.text_secondary),
                            );
                        });
                    });
            }
            SessionState::Guest => {
                self.render_login(ui, &ctx, palette);
            }
            SessionState::Authed(_) => {
                self.render_authed(ui, palette);
                if let Some(notice) = &self.notice {
                    egui::Area::new(egui::Id::unique("global_notice"))
                        .anchor(Align2::CENTER_TOP, Vec2::new(0.0, 14.0))
                        .order(egui::Order::Foreground)
                        .show(&ctx, |ui| {
                            egui::Frame::NONE
                                .fill(if notice.error {
                                    palette.negative_soft
                                } else {
                                    palette.accent_soft
                                })
                                .stroke(Stroke::new(
                                    1.0,
                                    if notice.error {
                                        palette.negative
                                    } else {
                                        palette.accent_border
                                    },
                                ))
                                .corner_radius(egui::CornerRadius::same(9))
                                .inner_margin(Margin::symmetric(14, 8))
                                .show(ui, |ui| {
                                    ui.add(
                                        egui::Label::new(
                                            RichText::new(&notice.text).size(12.0).color(
                                                if notice.error {
                                                    palette.negative
                                                } else {
                                                    palette.accent
                                                },
                                            ),
                                        )
                                        .wrap(),
                                    );
                                });
                        });
                }
            }
        }
        if let Some(path) = self.screenshot_path.clone() {
            if !self.screenshot_requested && Instant::now() >= self.screenshot_after {
                self.screenshot_requested = true;
                let exit_after = self.screenshot_exit;
                ctx.request_screenshot(move |image| {
                    let [width, height] = image.resolution();
                    let mut rgba = Vec::with_capacity(width * height * 4);
                    for pixel in image.pixels() {
                        rgba.extend_from_slice(&pixel.to_array());
                    }
                    let result = match image::RgbaImage::from_raw(width as u32, height as u32, rgba)
                    {
                        Some(image) => image.save(&path).map_err(|error| error.to_string()),
                        None => Err("截图缓冲区无效".to_owned()),
                    };
                    if let Err(error) = result {
                        eprintln!("截图保存失败：{error:?}");
                    }
                    if exit_after {
                        std::process::exit(0);
                    }
                });
            }
        }
        ctx.request_repaint_after(Duration::from_secs(1));
    }
}

fn plan_input_from_view(plan: &FundPlanView, enabled_override: Option<bool>) -> Value {
    json!({
        "fundCode": plan.fund_code,
        "amount": plan.amount,
        "frequency": plan.frequency,
        "weekday": plan.weekday,
        "dayOfMonth": plan.day_of_month,
        "startDate": plan.start_date,
        "endDate": plan.end_date,
        "enabled": enabled_override.unwrap_or(plan.enabled),
        "autoExecute": plan.auto_execute,
        "platform": plan.platform,
        "note": plan.note,
    })
}
