use crate::app::{ActionKind, App, DetailTab};
use crate::format::{
    format_datetime, format_money, format_number, format_percent, format_signed_money,
    format_weight,
};
use crate::forms::ConfirmAction;
use crate::forms::ConfirmState;
use crate::models::{
    allocation_color, allocation_label, allocation_target, asset_class_label, frequency_label,
    FundInfo, FundPlanView, FundPosition, FundTransaction,
};
use crate::theme::{Palette, RichTextExt};
use crate::ui_performance;
use crate::widgets;
use eframe::egui::{self, Align, CornerRadius, FontId, Layout, Margin, RichText, Stroke, Ui, Vec2};
use serde_json::json;
use std::collections::HashMap;

pub fn render(app: &mut App, ui: &mut Ui, palette: Palette) {
    let context = ui.ctx().clone();
    widgets::page_header(
        ui,
        palette,
        "PORTFOLIO",
        "资产配置",
        "按现有分类管理基金账本；选择左侧基金，即可在右侧设置定投、补录交易和查看收益。",
        |ui| {
            if widgets::primary_button(ui, palette, "＋ 添加基金").clicked() {
                app.open_add_fund_form(None);
            }
            let refresh_label = if app.refreshing {
                "刷新中…"
            } else {
                "刷新净值并执行计划"
            };
            if widgets::secondary_button(ui, palette, refresh_label).clicked() && !app.refreshing {
                app.start_refresh(&context);
            }
        },
    );

    if let Some(error) = &app.data_error {
        widgets::banner(ui, palette, &format!("刷新失败：{error}"), true);
        ui.add_space(8.0);
    }

    let Some(data) = app.dashboard.clone() else {
        if app.loading_data {
            widgets::empty_panel(
                ui,
                palette,
                "正在读取基金账本…",
                "正在加载持仓、定投计划与净值数据。",
            );
        } else if let Some(error) = &app.data_error {
            widgets::empty_panel(ui, palette, "基金账本加载失败", error);
        } else {
            widgets::empty_panel(
                ui,
                palette,
                "还没有基金账户",
                "点击右上角「添加基金」开始记录第一只基金。",
            );
        }
        return;
    };

    let cash_balance = app.cash.as_ref().map(|cash| cash.balance).unwrap_or(0.0);
    let pending_amount = data
        .pending_orders
        .iter()
        .map(|order| order.amount)
        .sum::<f64>();
    let pending_count = data.pending_orders.len();
    let total_assets = data.total.market_value + pending_amount + cash_balance;
    let cumulative_invested = data.total.total_buy_cost + pending_amount;
    let cash_text = app
        .cash
        .as_ref()
        .map(|cash| format_money(cash.balance))
        .unwrap_or_else(|| "—".to_owned());

    ui.columns(4, |columns| {
        widgets::metric_card(
            &mut columns[0],
            palette,
            "总资产额",
            &format_money(total_assets),
            &format!(
                "基金 {} · 现金 {}{}",
                format_money(data.total.market_value),
                cash_text,
                if pending_amount > 0.0 {
                    format!(" · 待确认 {}", format_money(pending_amount))
                } else {
                    String::new()
                }
            ),
            None,
        );
        widgets::metric_card(
            &mut columns[1],
            palette,
            "基金持仓成本",
            &format_money(data.total.cost_basis),
            &format!(
                "累计投入 {}{}",
                format_money(cumulative_invested),
                if pending_amount > 0.0 {
                    format!("（含待确认 {}）", format_money(pending_amount))
                } else {
                    String::new()
                }
            ),
            None,
        );
        widgets::metric_card(
            &mut columns[2],
            palette,
            "基金累计收益",
            &format_signed_money(data.total.total_pnl),
            &format!(
                "{} · 含已卖出 {}",
                format_percent(data.total.total_return),
                format_signed_money(data.total.realized_pnl)
            ),
            Some(palette.tone(data.total.total_pnl)),
        );
        widgets::metric_card(
            &mut columns[3],
            palette,
            "时间加权收益 TWR",
            &format_percent(data.performance.summary.cumulative_return),
            &format!(
                "净值更新 {}",
                format_datetime(data.nav_updated_at.as_deref())
            ),
            Some(palette.tone(data.performance.summary.cumulative_return)),
        );
    });
    ui.add_space(12.0);

    let active_plans = data.plans.iter().filter(|plan| plan.enabled).count();
    let next_plan = data
        .plans
        .iter()
        .filter(|plan| plan.enabled)
        .filter_map(|plan| plan.next_execution_date.as_deref())
        .min();
    let pending_plan_count: u32 = data
        .plans
        .iter()
        .filter(|plan| plan.enabled)
        .map(|plan| plan.pending_count)
        .sum();
    let plan_text = if active_plans > 0 {
        format!(
            "启用 {active_plans} 个计划{}{}",
            next_plan
                .map(|date| format!(" · 下一次 {date}"))
                .unwrap_or_default(),
            if pending_plan_count > 0 {
                format!(" · 待执行 {pending_plan_count} 期")
            } else {
                String::new()
            }
        )
    } else {
        "还没有启用的定投计划；选择基金后在右侧创建。".to_owned()
    };
    let plan_brief = format!(
        "{}{}{}",
        plan_text,
        if pending_count > 0 {
            format!(
                " · 份额待确认 {pending_count} 期 {}",
                format_money(pending_amount)
            )
        } else {
            String::new()
        },
        if data.dca_invested_amount > 0.0 {
            format!(" · 定投累计投入 {}", format_money(data.dca_invested_amount))
        } else {
            String::new()
        }
    );
    egui::Frame::NONE
        .fill(palette.accent_soft)
        .stroke(egui::Stroke::new(1.0, palette.accent_border))
        .corner_radius(egui::CornerRadius::same(11))
        .inner_margin(egui::Margin::symmetric(12, 9))
        .show(ui, |ui| {
            ui.horizontal_wrapped(|ui| {
                egui::Frame::NONE
                    .fill(palette.accent_soft_strong)
                    .corner_radius(egui::CornerRadius::same(6))
                    .inner_margin(egui::Margin::symmetric(9, 2))
                    .show(ui, |ui| {
                        ui.label(
                            RichText::new("定投")
                                .size(11.5)
                                .semibold()
                                .color(palette.accent),
                        );
                    });
                ui.add(
                    egui::Label::new(
                        RichText::new(plan_brief)
                            .size(12.5)
                            .color(palette.text_secondary)
                            .line_height(Some(19.0)),
                    )
                    .wrap(),
                );
            });
        });
    ui.add_space(16.0);

    ui.horizontal_top(|ui| {
        ui.allocate_ui_with_layout(
            Vec2::new(360.0, 680.0),
            Layout::top_down(Align::Min),
            |ui| {
                render_tree(app, ui, palette, &data);
            },
        );
        ui.add_space(16.0);
        ui.vertical(|ui| {
            render_detail(app, ui, palette, &data);
        });
    });
    ui_performance::render_embedded(app, ui, palette);
}

fn render_tree(app: &mut App, ui: &mut Ui, palette: Palette, data: &crate::models::FundDashboard) {
    let mut plan_count_by_code: HashMap<&str, usize> = HashMap::new();
    for plan in &data.plans {
        *plan_count_by_code
            .entry(plan.fund_code.as_str())
            .or_default() += 1;
    }
    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("分类与基金")
                    .size(15.0)
                    .semibold()
                    .color(palette.text),
            );
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.label(
                    RichText::new(format!("{} 只基金", data.funds.len()))
                        .size(12.0)
                        .color(palette.text_muted),
                );
            });
        });
        ui.add_space(8.0);
        egui::Frame::NONE
            .fill(palette.input)
            .stroke(Stroke::new(1.0, palette.border))
            .corner_radius(CornerRadius::same(8))
            .inner_margin(Margin::symmetric(10, 0))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.set_min_height(38.0);
                ui.horizontal(|ui| {
                    widgets::search_icon(ui, palette, 16.0);
                    let clear_width = if app.search.is_empty() { 0.0 } else { 40.0 };
                    let search_width = (ui.available_width() - clear_width - 2.0).max(80.0);
                    let _ = ui.add(
                        egui::TextEdit::singleline(&mut app.search)
                            .frame(egui::Frame::NONE)
                            .hint_text("搜索基金名称或代码")
                            .font(FontId::proportional(13.0))
                            .desired_width(search_width)
                            .margin(Margin::symmetric(0, 8)),
                    );
                    if !app.search.is_empty()
                        && widgets::ghost_icon_button(ui, palette, "×", 30.0, 16.0).clicked()
                    {
                        app.search.clear();
                    }
                });
            });
        ui.add_space(8.0);
        let query = app.search.trim().to_lowercase();
        let mut toggled: Option<String> = None;
        let mut open_add: Option<String> = None;
        let mut selected_cash_clicked = false;
        let mut selected_fund_clicked: Option<String> = None;
        let mut visible_count = 0usize;
        let mut scrolled_to_selected = false;
        let list_height = (ui.available_height() - 4.0).max(260.0);
        egui::ScrollArea::vertical()
            .id_salt("allocation_tree_scroll")
            .max_height(list_height)
            .show(ui, |ui| {
                for (category_index, category) in data.categories.iter().enumerate() {
                    let funds: Vec<&FundPosition> = category
                        .funds
                        .iter()
                        .filter(|fund| {
                            query.is_empty()
                                || fund.name.to_lowercase().contains(&query)
                                || fund.code.to_lowercase().contains(&query)
                        })
                        .collect();
                    if !query.is_empty() && funds.is_empty() {
                        continue;
                    }
                    visible_count += 1;
                    let is_open = !query.is_empty() || app.expanded.contains(&category.key);
                    ui.add_space(4.0);
                    let (toggle_clicked, add_clicked) = widgets::tree_category_header(
                        ui,
                        palette,
                        &category.label,
                        allocation_color(&category.key),
                        is_open,
                    );
                    if toggle_clicked {
                        toggled = Some(category.key.clone());
                    }
                    if add_clicked {
                        open_add = Some(category.key.clone());
                    }
                    ui.add_space(2.0);
                    ui.horizontal(|ui| {
                        ui.add_space(34.0);
                        let weight = format_weight(category.weight);
                        let target = allocation_target(&category.key);
                        ui.label(
                            RichText::new(if category.key == "cash" {
                                "现金合计".to_owned()
                            } else {
                                format!(
                                    "{} · 占比 {}",
                                    target
                                        .map(|target| format!("目标 {target:.0}%"))
                                        .unwrap_or_else(|| "无目标".to_owned()),
                                    weight
                                )
                            })
                            .size(12.0)
                            .color(palette.text_muted),
                        );
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            let value = if category.key == "cash" {
                                category.market_value
                                    + app.cash.as_ref().map(|cash| cash.balance).unwrap_or(0.0)
                            } else {
                                category.market_value
                            };
                            ui.label(
                                RichText::new(format_money(value))
                                    .size(12.0)
                                    .color(palette.text_secondary),
                            );
                        });
                    });
                    if is_open {
                        ui.add_space(4.0);
                        ui.horizontal(|ui| {
                            ui.add_space(20.0);
                            ui.vertical(|ui| {
                                ui.spacing_mut().item_spacing.y = 2.0;
                                if category.key == "cash" {
                                    let cash_balance =
                                        app.cash.as_ref().map(|cash| cash.balance).unwrap_or(0.0);
                                    let row = widgets::tree_fund_row(
                                        ui,
                                        palette,
                                        app.cash_selected,
                                        "现金账户",
                                        "定投扣款 · 只做定期校准",
                                        &format_money(cash_balance),
                                        "可用现金",
                                        palette.text_secondary,
                                        "",
                                        palette.text_muted,
                                    );
                                    if row.clicked() {
                                        selected_cash_clicked = true;
                                    }
                                }
                                for fund in &funds {
                                    let active =
                                        !app.cash_selected && app.selected_fund == fund.code;
                                    let latest = data
                                        .fund_performance
                                        .get(&fund.code)
                                        .and_then(|series| series.points.last());
                                    let plan_count = plan_count_by_code
                                        .get(fund.code.as_str())
                                        .copied()
                                        .unwrap_or(0);
                                    let subtitle = format!(
                                        "{} · {}",
                                        fund.code,
                                        if plan_count > 0 {
                                            format!("定投 {plan_count} 个")
                                        } else {
                                            "未设定投".to_owned()
                                        }
                                    );
                                    let today = latest
                                        .and_then(|point| point.daily_profit)
                                        .map(|value| format!("今日 {}", format_signed_money(value)))
                                        .unwrap_or_else(|| "今日 —".to_owned());
                                    let today_color = latest
                                        .and_then(|point| point.daily_profit)
                                        .map(|value| palette.tone(value))
                                        .unwrap_or(palette.text_muted);
                                    let row = widgets::tree_fund_row(
                                        ui,
                                        palette,
                                        active,
                                        &fund.name,
                                        &subtitle,
                                        &format_money(fund.market_value),
                                        &format_signed_money(fund.total_pnl),
                                        palette.tone(fund.total_pnl),
                                        &today,
                                        today_color,
                                    );
                                    if active && app.pending_tree_scroll {
                                        row.scroll_to_me(Some(Align::Center));
                                        scrolled_to_selected = true;
                                    }
                                    if row.clicked() {
                                        selected_fund_clicked = Some(fund.code.clone());
                                    }
                                }
                                if category.key != "cash" && funds.is_empty() {
                                    ui.horizontal(|ui| {
                                        ui.label(
                                            RichText::new("该分类暂无基金")
                                                .size(12.5)
                                                .color(palette.text_muted),
                                        );
                                        let link = ui.add(
                                            egui::Button::new(
                                                RichText::new("添加基金")
                                                    .size(12.5)
                                                    .color(palette.accent),
                                            )
                                            .frame(false),
                                        );
                                        if link.clicked() {
                                            open_add = Some(category.key.clone());
                                        }
                                    });
                                }
                            });
                        });
                    }
                    if category_index + 1 < data.categories.len() {
                        ui.add_space(6.0);
                        ui.separator();
                    }
                }
                if visible_count == 0 {
                    ui.add_space(12.0);
                    ui.vertical_centered(|ui| {
                        ui.label(
                            RichText::new("没有找到匹配的基金")
                                .size(12.5)
                                .color(palette.text_secondary),
                        );
                        if widgets::small_button(ui, palette, "清空搜索").clicked() {
                            app.search.clear();
                        }
                    });
                }
            });
        if scrolled_to_selected {
            app.pending_tree_scroll = false;
        }
        if let Some(key) = toggled {
            if app.expanded.contains(&key) {
                app.expanded.remove(&key);
            } else {
                app.expanded.insert(key);
            }
        }
        if let Some(key) = open_add {
            app.open_add_fund_form(Some(key));
        }
        if selected_cash_clicked {
            app.select_cash();
        }
        if let Some(code) = selected_fund_clicked {
            app.select_fund(&code, None);
        }
    });
}

fn render_detail(
    app: &mut App,
    ui: &mut Ui,
    palette: Palette,
    data: &crate::models::FundDashboard,
) {
    if app.cash_selected {
        render_cash_detail(app, ui, palette);
        return;
    }
    let Some(position) = data
        .positions
        .iter()
        .find(|position| position.code == app.selected_fund)
    else {
        widgets::empty_panel(
            ui,
            palette,
            if data.funds.is_empty() {
                "还没有基金账户"
            } else {
                "从左侧选择一只基金"
            },
            if data.funds.is_empty() {
                "点击右上角「添加基金」，开始登记第一只基金。"
            } else {
                "选择基金后可在右侧设置定投、补录交易和查看收益。"
            },
        );
        return;
    };
    let Some(fund) = data.funds.iter().find(|fund| fund.code == position.code) else {
        return;
    };
    let plans: Vec<&FundPlanView> = data
        .plans
        .iter()
        .filter(|plan| plan.fund_code == fund.code)
        .collect();
    let transactions: Vec<&FundTransaction> = data
        .transactions
        .iter()
        .filter(|transaction| transaction.fund_code == fund.code)
        .collect();
    let pending_orders: Vec<&crate::models::FundPendingOrder> = data
        .pending_orders
        .iter()
        .filter(|order| order.fund_code == fund.code)
        .collect();
    let latest_point = data
        .fund_performance
        .get(&fund.code)
        .and_then(|series| series.points.last());
    let today_profit = latest_point.and_then(|point| point.daily_profit);

    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new("●")
                            .size(12.0)
                            .color(allocation_color(&position.allocation_key)),
                    );
                    ui.add(
                        egui::Label::new(
                            RichText::new(&position.name)
                                .size(20.0)
                                .semibold()
                                .color(palette.text),
                        )
                        .wrap(),
                    );
                });
                ui.label(
                    RichText::new(format!(
                        "{} · {}{}",
                        position.code,
                        asset_class_label(&position.asset_class),
                        position
                            .company
                            .as_ref()
                            .map(|company| format!(" · {company}"))
                            .unwrap_or_default()
                    ))
                    .size(12.5)
                    .color(palette.text_secondary),
                );
                ui.label(
                    RichText::new(format!(
                        "最新净值 {} · {} · 数据截至 {}",
                        format_number(position.latest_nav, 4),
                        position.nav_date,
                        data.as_of
                    ))
                    .size(12.5)
                    .color(palette.text_muted),
                );
            });
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let mut allocation = position.allocation_key.clone();
                egui::ComboBox::from_id_salt("fund_allocation")
                    .selected_text(allocation_label(&allocation))
                    .width(128.0)
                    .show_ui(ui, |ui| {
                        for key in crate::models::ALLOCATION_KEYS {
                            ui.selectable_value(
                                &mut allocation,
                                key.to_owned(),
                                allocation_label(key),
                            );
                        }
                    });
                ui.label(
                    RichText::new("归属分类")
                        .size(12.0)
                        .color(palette.text_secondary),
                );
                if allocation != position.allocation_key && app.action_pending.is_none() {
                    app.start_action(
                        ui.ctx(),
                        ActionKind::SetAllocation {
                            code: position.code.clone(),
                            category: allocation.clone(),
                        },
                        "fund.setAllocation",
                        json!({ "code": position.code, "allocationKey": allocation }),
                    );
                }
            });
        });
        ui.add_space(12.0);
        ui.columns(3, |columns| {
            widgets::stat_card(
                &mut columns[0],
                palette,
                "当前市值",
                &format_money(position.market_value),
                &format!("持有份额 {}", format_number(position.shares, 2)),
                None,
            );
            widgets::stat_card(
                &mut columns[1],
                palette,
                "今日收益",
                &today_profit
                    .map(format_signed_money)
                    .unwrap_or_else(|| "—".to_owned()),
                &format!(
                    "净值日 {}",
                    latest_point.map(|point| point.date.as_str()).unwrap_or("—")
                ),
                today_profit.map(|value| palette.tone(value)),
            );
            widgets::stat_card(
                &mut columns[2],
                palette,
                "持仓成本",
                &format_money(position.cost_basis),
                &format!("平均成本 {}", format_number(position.avg_cost, 4)),
                None,
            );
        });
        ui.add_space(10.0);
        ui.columns(3, |columns| {
            widgets::stat_card(
                &mut columns[0],
                palette,
                "持仓收益",
                &format_signed_money(position.holding_pnl),
                &format_percent(position.holding_return),
                Some(palette.tone(position.holding_pnl)),
            );
            widgets::stat_card(
                &mut columns[1],
                palette,
                "已实现收益",
                &format_signed_money(position.realized_pnl),
                "卖出部分累计",
                Some(palette.tone(position.realized_pnl)),
            );
            widgets::stat_card(
                &mut columns[2],
                palette,
                "累计收益",
                &format_signed_money(position.total_pnl),
                &format_percent(position.total_return),
                Some(palette.tone(position.total_pnl)),
            );
        });
        ui.add_space(10.0);
        ui.scope(|ui| {
            ui.spacing_mut().item_spacing.x = 4.0;
            ui.spacing_mut().item_spacing.y = 0.0;
            ui.horizontal(|ui| {
                let plan_active = app.detail_tab == DetailTab::Plans;
                let tx_active = app.detail_tab == DetailTab::Transactions;
                if widgets::tab_button(ui, palette, "定投计划", plans.len(), plan_active).clicked()
                {
                    app.detail_tab = if plan_active {
                        DetailTab::None
                    } else {
                        DetailTab::Plans
                    };
                }
                if widgets::tab_button(ui, palette, "交易流水", transactions.len(), tx_active)
                    .clicked()
                {
                    app.detail_tab = if tx_active {
                        DetailTab::None
                    } else {
                        DetailTab::Transactions
                    };
                }
            });
            ui.separator();
        });
        match app.detail_tab {
            DetailTab::Plans => render_plans_tab(app, ui, palette, fund, position, &plans),
            DetailTab::Transactions => {
                render_transactions_tab(app, ui, palette, fund, &transactions, &pending_orders)
            }
            DetailTab::None => {}
        }
    });
}

fn render_plans_tab(
    app: &mut App,
    ui: &mut Ui,
    palette: Palette,
    fund: &FundInfo,
    position: &FundPosition,
    plans: &[&FundPlanView],
) {
    let context = ui.ctx().clone();
    ui.add_space(6.0);
    ui.horizontal(|ui| {
        widgets::field_hint(
            ui,
            palette,
            "到期按公布净值自动生成买入记录，重复执行不会重复入账。",
        );
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            if widgets::primary_button(ui, palette, "＋ 新建定投计划").clicked() {
                app.open_plan_form(fund, None, &position.allocation_key);
            }
        });
    });
    ui.add_space(6.0);
    if plans.is_empty() {
        widgets::soft_frame(palette).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.vertical_centered(|ui| {
                ui.label(
                    RichText::new("这只基金还没有定投计划")
                        .size(13.5)
                        .semibold()
                        .color(palette.text),
                );
                ui.label(
                    RichText::new("设置每期金额和频率后，系统会按公布净值自动记账。")
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            });
        });
        return;
    }
    for plan in plans {
        widgets::soft_frame(palette).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.add(
                        egui::Label::new(
                            RichText::new(format_money(plan.amount))
                                .size(16.0)
                                .semibold()
                                .color(palette.text),
                        ),
                    );
                    ui.label(
                        RichText::new(frequency_label(
                            &plan.frequency,
                            plan.weekday,
                            plan.day_of_month,
                        ))
                        .size(12.5)
                        .color(palette.text_muted),
                    );
                });
                ui.add_space(18.0);
                ui.vertical(|ui| {
                    ui.label(
                        RichText::new("下一次")
                            .size(11.5)
                            .color(palette.text_muted),
                    );
                    ui.label(
                        RichText::new(
                            plan.next_execution_date.as_deref().unwrap_or("—"),
                        )
                        .size(12.5)
                        .color(palette.text),
                    );
                });
                ui.add_space(18.0);
                ui.vertical(|ui| {
                    ui.label(
                        RichText::new("最近执行")
                            .size(11.5)
                            .color(palette.text_muted),
                    );
                    ui.label(
                        RichText::new(plan.last_executed_date.as_deref().unwrap_or("—"))
                            .size(12.5)
                            .color(palette.text),
                    );
                });
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if app.action_pending.is_none() {
                        if widgets::small_danger_button(ui, palette, "删除").clicked() {
                            app.ask_confirm(ConfirmState {
                                title: "删除定投计划".to_owned(),
                                description: format!(
                                    "删除「{}」的定投计划？已生成的历史交易会保留，尚未确认份额的定投会取消并退回现金，之后不会再自动执行。",
                                    fund.name
                                ),
                                confirm_label: "删除".to_owned(),
                                action: ConfirmAction::DeletePlan {
                                    id: plan.id,
                                    code: fund.code.clone(),
                                    category: position.allocation_key.clone(),
                                },
                            });
                        }
                        if widgets::small_danger_button(ui, palette, "重置").clicked() {
                            app.ask_confirm(ConfirmState {
                                title: "重置定投计划".to_owned(),
                                description: format!(
                                    "重置「{}」的定投计划？将删除该计划、自动生成的全部交易记录和份额待确认的定投，基金份额和收益会重新计算；手工补录、期初持仓和其他计划不受影响。",
                                    fund.name
                                ),
                                confirm_label: "重置".to_owned(),
                                action: ConfirmAction::ResetPlan {
                                    id: plan.id,
                                    code: fund.code.clone(),
                                    category: position.allocation_key.clone(),
                                },
                            });
                        }
                        if widgets::small_button(ui, palette, "编辑").clicked() {
                            app.open_plan_form(fund, Some(plan), &position.allocation_key);
                        }
                        let toggle_label = if plan.enabled { "停用" } else { "启用" };
                        if widgets::small_button(ui, palette, toggle_label).clicked() {
                            app.toggle_plan(&context, plan, &position.allocation_key);
                        }
                    }
                });
            });
            ui.add_space(3.0);
            ui.horizontal_wrapped(|ui| {
                widgets::pill(
                    ui,
                    if plan.enabled { "启用" } else { "已停用" },
                    if plan.enabled {
                        palette.positive_soft
                    } else {
                        palette.panel_soft
                    },
                    if plan.enabled {
                        palette.positive
                    } else {
                        palette.text_muted
                    },
                );
                if plan.history_summary.confirming_count > 0 {
                    widgets::pill(
                        ui,
                        format!("份额待确认 {} 期", plan.history_summary.confirming_count),
                        palette.warning_soft,
                        palette.warning,
                    );
                }
                if plan.pending_count > 0 {
                    widgets::pill(
                        ui,
                        format!("待执行 {} 期", plan.pending_count),
                        palette.warning_soft,
                        palette.warning,
                    );
                }
                if plan.history_summary.skipped_count > 0 {
                    widgets::pill(
                        ui,
                        format!("未执行 {} 期", plan.history_summary.skipped_count),
                        palette.panel_soft,
                        palette.text_secondary,
                    );
                }
                if plan.history_summary.revoked_count > 0 {
                    widgets::pill(
                        ui,
                        format!("已撤销 {} 期", plan.history_summary.revoked_count),
                        palette.panel_soft,
                        palette.text_secondary,
                    );
                }
                if !plan.auto_execute {
                    widgets::pill(ui, "仅记录", palette.panel_soft, palette.text_secondary);
                }
            });
            if plan.platform.is_some() || plan.note.is_some() {
                ui.label(
                    RichText::new(
                        [plan.platform.as_deref(), plan.note.as_deref()]
                            .into_iter()
                            .flatten()
                            .collect::<Vec<_>>()
                            .join(" · "),
                    )
                    .size(12.0)
                    .color(palette.text_muted),
                );
            }
            let summary = format!(
                "历史明细   已执行 {} 期 · 累计投入 {}{}{}",
                plan.history_summary.executed_count,
                format_money(plan.history_summary.invested_amount),
                if plan.history_summary.confirming_count > 0 {
                    format!(
                        " · 份额待确认 {} 期 {}",
                        plan.history_summary.confirming_count,
                        format_money(plan.history_summary.confirming_amount)
                    )
                } else {
                    String::new()
                },
                if plan.history_summary.pending_count > 0 {
                    format!(" · 待执行 {} 期", plan.history_summary.pending_count)
                } else {
                    String::new()
                }
            );
            egui::CollapsingHeader::new(
                RichText::new(summary)
                    .size(12.5)
                    .color(palette.text_secondary),
            )
                .id_salt(format!("plan_history_{}", plan.id))
                .default_open(false)
                .show(ui, |ui| {
                    if plan.history.is_empty() {
                        widgets::field_hint(
                            ui,
                            palette,
                            "还没有可执行的定投期次；开始日期早于今天时，净值公布后会按历史净值补记。",
                        );
                        return;
                    }
                    egui::ScrollArea::vertical()
                        .id_salt(format!("plan_history_body_{}", plan.id))
                        .max_height(260.0)
                        .show(ui, |ui| {
                            egui::Grid::new(format!("plan_history_table_{}", plan.id))
                                .num_columns(4)
                                .spacing([12.0, 7.0])
                                .show(ui, |ui| {
                                    for label in ["期次", "金额", "状态", "记账信息"] {
                                        ui.label(
                                            RichText::new(label)
                                                .size(11.5)
                                                .color(palette.text_muted),
                                        );
                                    }
                                    ui.end_row();
                                    for entry in &plan.history {
                                        ui.label(
                                            RichText::new(&entry.scheduled_date)
                                                .size(12.0)
                                                .color(palette.text_secondary),
                                        );
                                        ui.label(
                                            RichText::new(format_money(entry.amount))
                                                .size(12.0)
                                                .color(palette.text),
                                        );
                                        let (label, color) = match entry.status.as_str() {
                                            "executed" => ("已执行", palette.positive),
                                            "confirming" => ("份额待确认", palette.warning),
                                            "pending" => ("待执行", palette.warning),
                                            "revoked" => ("已撤销", palette.text_muted),
                                            _ => ("未执行", palette.text_muted),
                                        };
                                        ui.label(RichText::new(label).size(12.0).color(color));
                                        let booking = match entry.status.as_str() {
                                            "executed" => format!(
                                                "{}{}{}",
                                                entry.date.as_deref().unwrap_or("—"),
                                                entry
                                                    .shares
                                                    .map(|shares| format!(
                                                        " · {} 份",
                                                        format_number(shares, 4)
                                                    ))
                                                    .unwrap_or_default(),
                                                entry
                                                    .nav
                                                    .map(|nav| format!(
                                                        " · 净值 {}",
                                                        format_number(nav, 4)
                                                    ))
                                                    .unwrap_or_default()
                                            ),
                                            "confirming" => {
                                                "已从现金账户扣款，净值公布后确认份额".to_owned()
                                            }
                                            "pending" => "等待自动补记".to_owned(),
                                            "revoked" => "已撤销，不再自动补记".to_owned(),
                                            _ => if plan.auto_execute {
                                                "计划已停用".to_owned()
                                            } else {
                                                "自动生成已关闭".to_owned()
                                            },
                                        };
                                        ui.add(
                                            egui::Label::new(
                                                RichText::new(booking)
                                                    .size(12.0)
                                                    .color(palette.text_muted),
                                            )
                                            .wrap(),
                                        );
                                        ui.end_row();
                                    }
                                });
                        });
                    if plan.history_summary.truncated {
                        widgets::field_hint(
                            ui,
                            palette,
                            &format!(
                                "仅展示最近 {} 期，共 {} 期；完整记录可在交易流水查看。",
                                plan.history.len(),
                                plan.history_summary.total
                            ),
                        );
                    }
                });
        });
        ui.add_space(8.0);
    }
}

fn render_transactions_tab(
    app: &mut App,
    ui: &mut Ui,
    palette: Palette,
    fund: &FundInfo,
    transactions: &[&FundTransaction],
    pending_orders: &[&crate::models::FundPendingOrder],
) {
    let opening_transactions: Vec<&&FundTransaction> = transactions
        .iter()
        .filter(|transaction| transaction.source == "opening")
        .collect();
    ui.add_space(6.0);
    ui.horizontal(|ui| {
        widgets::field_hint(
            ui,
            palette,
            "期初持仓可添加多笔并分别记录平台；撤销定投后该期不会再次自动补记。",
        );
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            if widgets::primary_button(ui, palette, "＋ 补录交易").clicked() {
                app.open_manual_form(
                    fund,
                    Some(
                        app.dashboard
                            .as_ref()
                            .and_then(|data| data.positions.iter().find(|p| p.code == fund.code))
                            .map(|position| position.nav_date.clone())
                            .unwrap_or_else(crate::forms::today_string),
                    ),
                );
            }
            if widgets::secondary_button(ui, palette, "添加期初持仓").clicked() {
                app.open_opening_form(fund);
            }
        });
    });
    ui.add_space(6.0);
    if !pending_orders.is_empty() {
        let pending_amount: f64 = pending_orders.iter().map(|order| order.amount).sum();
        egui::Frame::NONE
            .fill(palette.warning_soft)
            .stroke(egui::Stroke::new(1.0, palette.warning_border))
            .corner_radius(egui::CornerRadius::same(10))
            .inner_margin(egui::Margin::symmetric(12, 9))
            .show(ui, |ui| {
                ui.horizontal_wrapped(|ui| {
                    ui.label(
                        RichText::new("份额待确认")
                            .size(12.5)
                            .semibold()
                            .color(palette.warning),
                    );
                    ui.label(
                        RichText::new(format!(
                            "{} 笔 · 待确认金额 {}",
                            pending_orders.len(),
                            format_money(pending_amount)
                        ))
                        .size(12.5)
                        .color(palette.text_secondary),
                    );
                    ui.label(
                        RichText::new("已从现金账户扣款，净值公布后自动确认份额")
                            .size(11.5)
                            .color(palette.text_muted),
                    );
                });
            });
        ui.add_space(6.0);
    }
    if !opening_transactions.is_empty() {
        let opening_shares: f64 = opening_transactions
            .iter()
            .map(|transaction| transaction.shares)
            .sum();
        let opening_cost: f64 = opening_transactions
            .iter()
            .map(|transaction| transaction.amount)
            .sum();
        widgets::soft_frame(palette).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal_wrapped(|ui| {
                ui.label(
                    RichText::new("期初持仓")
                        .size(12.0)
                        .color(palette.text_secondary),
                );
                ui.label(
                    RichText::new(format!("{} 笔", opening_transactions.len()))
                        .size(12.5)
                        .semibold()
                        .color(palette.text),
                );
                ui.label(
                    RichText::new(format!("合计份额 {}", format_number(opening_shares, 4)))
                        .size(12.5)
                        .color(palette.text_secondary),
                );
                ui.label(
                    RichText::new(format!("合计成本 {}", format_money(opening_cost)))
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            });
        });
        ui.add_space(6.0);
    }
    if transactions.is_empty() && pending_orders.is_empty() {
        widgets::soft_frame(palette).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.vertical_centered(|ui| {
                ui.label(
                    RichText::new("还没有交易记录")
                        .size(13.5)
                        .semibold()
                        .color(palette.text),
                );
                ui.label(
                    RichText::new("首次建仓、补录买入或卖出都可以从这里记录。")
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            });
        });
        return;
    }
    let mut pending_delete: Option<(i64, &'static str, String)> = None;
    egui::ScrollArea::horizontal()
        .id_salt("fund_transaction_scroll")
        .show(ui, |ui| {
            egui::Grid::new("fund_transaction_table")
                .num_columns(7)
                .spacing([12.0, 8.0])
                .show(ui, |ui| {
                    for label in ["日期", "方向", "金额", "份额", "净值", "来源", ""] {
                        ui.label(
                            RichText::new(label)
                                .size(11.5)
                                .color(palette.text_muted),
                        );
                    }
                    ui.end_row();
                    for order in pending_orders {
                        ui.label(
                            RichText::new(&order.scheduled_date)
                                .size(12.5)
                                .color(palette.text_secondary),
                        );
                        ui.label(RichText::new("买入").size(12.5).color(palette.positive));
                        ui.label(RichText::new(format_money(order.amount)).size(12.5));
                        ui.label(
                            RichText::new("份额待确认")
                                .size(11.5)
                                .color(palette.warning),
                        );
                        ui.label("—");
                        ui.label(
                            RichText::new(format!(
                                "定投 {}{}",
                                order.scheduled_date,
                                order
                                    .platform
                                    .as_ref()
                                    .map(|platform| format!(" · {platform}"))
                                    .unwrap_or_default()
                            ))
                            .size(12.0)
                            .color(palette.text_secondary),
                        );
                        ui.label("");
                        ui.end_row();
                    }
                    for transaction in transactions {
                        let is_opening = transaction.source == "opening";
                        let is_plan = transaction.source == "plan";
                        ui.label(
                            RichText::new(&transaction.date)
                                .size(12.5)
                                .color(palette.text_secondary),
                        );
                        ui.label(
                            RichText::new(if is_opening {
                                "期初"
                            } else if transaction.kind == "buy" {
                                "买入"
                            } else {
                                "卖出"
                            })
                            .size(12.5)
                            .color(if is_opening {
                                palette.text_secondary
                            } else if transaction.kind == "buy" {
                                palette.positive
                            } else {
                                palette.negative
                            }),
                        );
                        ui.label(
                            RichText::new(if is_opening {
                                format!("成本 {}", format_money(transaction.amount))
                            } else {
                                format_money(transaction.amount)
                            })
                            .size(12.5),
                        );
                        ui.label(
                            RichText::new(format_number(transaction.shares, 4)).size(12.5),
                        );
                        ui.label(RichText::new(format_number(transaction.nav, 4)).size(12.5));
                        ui.label(
                            RichText::new(format!(
                                "{}{}{}",
                                if is_opening {
                                    "期初持仓"
                                } else if is_plan {
                                    "定投"
                                } else {
                                    "手动"
                                },
                                if is_plan {
                                    transaction
                                        .scheduled_date
                                        .as_ref()
                                        .map(|date| format!(" {date}"))
                                        .unwrap_or_default()
                                } else {
                                    String::new()
                                },
                                transaction
                                    .platform
                                    .as_ref()
                                    .map(|platform| format!(" · {platform}"))
                                    .unwrap_or_default()
                            ))
                            .size(12.0)
                            .color(palette.text_secondary),
                        );
                        let action_label = if is_plan { "撤销" } else { "删除" };
                        let action = ui.add(
                            egui::Button::new(
                                RichText::new(action_label)
                                    .size(12.5)
                                    .color(palette.negative),
                            )
                            .frame(false),
                        );
                        if app.action_pending.is_none() && action.clicked() {
                            pending_delete = Some((
                                transaction.id,
                                action_label,
                                if is_plan {
                                    format!(
                                        "撤销 {} 这期定投记录？撤销后该期不会再次自动补记，基金账本会重新计算。",
                                        transaction.scheduled_date.as_deref().unwrap_or(&transaction.date)
                                    )
                                } else if is_opening {
                                    "删除这条期初持仓记录？删除后会重新计算这只基金的份额和收益。".to_owned()
                                } else {
                                    format!(
                                        "删除 {} 的手动{}记录？删除后会重新计算这只基金的份额和收益。",
                                        transaction.date,
                                        if transaction.kind == "buy" { "买入" } else { "卖出" }
                                    )
                                }
                            ));
                        } else {
                            ui.label("");
                        }
                        ui.end_row();
                    }
                });
        });
    if let Some((id, label, description)) = pending_delete {
        app.ask_confirm(ConfirmState {
            title: if label == "撤销" {
                "撤销定投记录".to_owned()
            } else {
                "删除交易记录".to_owned()
            },
            description,
            confirm_label: label.to_owned(),
            action: ConfirmAction::DeleteTransaction {
                id,
                code: fund.code.clone(),
            },
        });
    }
}

fn render_cash_detail(app: &mut App, ui: &mut Ui, palette: Palette) {
    let Some(cash) = app.cash.clone() else {
        widgets::empty_panel(
            ui,
            palette,
            "正在读取现金账户…",
            "现金余额与校准记录会在这里显示。",
        );
        return;
    };
    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new("●")
                            .size(12.0)
                            .color(allocation_color("cash")),
                    );
                    ui.label(
                        RichText::new("现金账户")
                            .size(20.0)
                            .semibold()
                            .color(palette.text),
                    );
                });
                ui.label(
                    RichText::new("用于定投扣款 · 只做定期校准")
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            });
        });
        ui.add_space(12.0);
        ui.label(
            RichText::new("当前余额")
                .size(12.0)
                .color(palette.text_muted),
        );
        ui.add(
            egui::Label::new(
                RichText::new(format_money(cash.balance))
                    .size(38.0)
                    .semibold()
                    .color(palette.text),
            ),
        );
        ui.add_space(8.0);
        ui.columns(2, |columns| {
            widgets::stat_card(
                &mut columns[0],
                palette,
                "上次校准",
                &cash
                    .calibrated_at
                    .as_deref()
                    .map(|value| format_datetime(Some(value)))
                    .unwrap_or_else(|| "尚未校准".to_owned()),
                "",
                None,
            );
            widgets::stat_card(
                &mut columns[1],
                palette,
                "最近变动",
                &cash
                    .updated_at
                    .as_deref()
                    .map(|value| format_datetime(Some(value)))
                    .unwrap_or_else(|| "—".to_owned()),
                "",
                None,
            );
        });
        ui.add_space(12.0);
        widgets::soft_frame(palette).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.label(
                RichText::new("校准余额")
                    .size(14.0)
                    .semibold()
                    .color(palette.text),
            );
            widgets::field_hint(
                ui,
                palette,
                "只更新余额，不改动基金、定投计划或历史交易。",
            );
            ui.add_space(6.0);
            widgets::field_label(ui, palette, "实际可用现金");
            let input = ui.add(
                egui::TextEdit::singleline(&mut app.cash_input)
                    .hint_text("核对账户后的实际余额")
                    .desired_width(f32::INFINITY)
                    .min_size(Vec2::new(0.0, 44.0))
                    .margin(Margin::symmetric(12, 10)),
            );
            if input.changed() {
                app.cash_form_error.clear();
                app.cash_form_notice.clear();
            }
            ui.add_space(6.0);
            if widgets::primary_button(ui, palette, "校准余额").clicked() {
                match app.cash_input.trim().parse::<f64>() {
                    Ok(value) if value.is_finite() && value >= 0.0 => {
                        app.cash_form_error.clear();
                        app.cash_form_notice.clear();
                        app.start_action(
                            ui.ctx(),
                            ActionKind::CalibrateCash,
                            "cash.calibrate",
                            json!({ "balance": value }),
                        );
                    }
                    _ => {
                        app.cash_form_error = "请输入大于等于 0 的实际现金余额".to_owned();
                        app.cash_form_notice.clear();
                    }
                }
            }
            if !app.cash_form_error.is_empty() {
                widgets::field_error(ui, palette, &app.cash_form_error);
            }
            if !app.cash_form_notice.is_empty() {
                ui.label(
                    RichText::new(&app.cash_form_notice)
                        .size(12.0)
                        .color(palette.positive),
                );
            }
            widgets::field_hint(
                ui,
                palette,
                "核对银行、支付宝或券商账户后的现金余额；只填余额，不填基金市值。定投提交（含份额待确认）时自动减少，撤销、重置或删除尚未确认的定投时自动退回。",
            );
        });
        widgets::field_hint(
            ui,
            palette,
            "这里不登记逐笔现金流水，也不要求把现金变动与基金定投做匹配；定投扣款由系统自动处理。",
        );
    });
}
