use crate::app::{ActionKind, App, DetailTab};
use crate::forms::{ConfirmAction, OpeningFormState, PlanFormState};
use crate::models::{allocation_label, ALLOCATION_KEYS};
use crate::theme::Palette;
use crate::widgets;
use eframe::egui::{self, Context, Margin, RichText, Ui};
use serde_json::json;

fn modal_frame(
    ctx: &Context,
    id: &str,
    palette: Palette,
    width: f32,
    content: impl FnOnce(&mut Ui),
) {
    let frame = widgets::card_frame(palette).inner_margin(Margin::same(20));
    egui::Modal::new(egui::Id::unique(id))
        .frame(frame)
        .show(ctx, |ui| {
            ui.set_width(width);
            content(ui);
        });
}

fn form_header(ui: &mut Ui, palette: Palette, title: &str, subtitle: &str) {
    ui.label(RichText::new(title).size(18.0).strong().color(palette.text));
    ui.add_space(2.0);
    widgets::field_hint(ui, palette, subtitle);
    ui.add_space(8.0);
    ui.separator();
    ui.add_space(6.0);
}

fn form_actions(ui: &mut Ui, palette: Palette, busy: bool, confirm_label: &str) -> (bool, bool) {
    ui.add_space(10.0);
    ui.horizontal(|ui| {
        let cancel = widgets::secondary_button(ui, palette, "取消");
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let submit = ui.add_enabled(
                !busy,
                egui::Button::new(RichText::new(confirm_label).color(egui::Color32::WHITE))
                    .fill(palette.accent)
                    .stroke(egui::Stroke::NONE)
                    .corner_radius(egui::CornerRadius::same(8)),
            );
            (cancel.clicked(), submit.clicked())
        })
        .inner
    })
    .inner
}

pub fn render_modals(app: &mut App, ctx: &Context, palette: Palette) {
    render_add_fund(app, ctx, palette);
    render_plan(app, ctx, palette);
    render_manual(app, ctx, palette);
    render_opening(app, ctx, palette);
    render_confirm(app, ctx, palette);
    render_logout_confirm(app, ctx, palette);
}

fn render_add_fund(app: &mut App, ctx: &Context, palette: Palette) {
    let Some(mut form) = app.add_fund_form.clone() else {
        return;
    };
    let busy = app.action_pending.is_some() || form.resolving;
    let mut cancel = false;
    let mut resolve = false;
    let mut submit = false;
    let submit_label = match (form.resolved.is_some(), form.action.as_str()) {
        (false, _) => "添加基金",
        (true, "opening") => "添加期初持仓",
        (true, _) => "创建计划并加入",
    };
    modal_frame(ctx, "add_fund_modal", palette, 580.0, |ui| {
        form_header(
            ui,
            palette,
            "添加基金",
            "查询基金后，选择设置定投计划或添加期初持仓；这样基金才会出现在账本里。",
        );
        egui::ScrollArea::vertical()
            .id_salt("add_fund_body")
            .max_height(610.0)
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                widgets::field_label(ui, palette, "基金代码");
                let code_response = ui.add(
                    egui::TextEdit::singleline(&mut form.code)
                        .hint_text("例如 021000")
                        .desired_width(190.0),
                );
                if code_response.changed() {
                    let resolved_changed = form
                        .resolved
                        .as_ref()
                        .map(|resolved| resolved.code != form.code.trim())
                        .unwrap_or(false);
                    if resolved_changed {
                        form.resolved = None;
                        form.plan = None;
                        form.opening = None;
                        form.error.clear();
                        if form.initial_category.is_none() && !form.category_touched {
                            form.allocation.clear();
                        }
                    }
                }
                ui.horizontal(|ui| {
                    if widgets::secondary_button(ui, palette, "查询基金").clicked() {
                        resolve = true;
                    }
                    if form.resolving {
                        ui.spinner();
                        ui.label(RichText::new("正在识别…").color(palette.text_secondary));
                    }
                });
                if let Some(fund) = &form.resolved {
                    ui.add_space(8.0);
                    widgets::soft_frame(palette).show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.label(RichText::new(&fund.name).strong().color(palette.text));
                        ui.label(
                            RichText::new(format!(
                                "{} · {}{}",
                                fund.code,
                                crate::models::asset_class_label(&fund.asset_class),
                                fund.company
                                    .as_ref()
                                    .map(|company| format!(" · {company}"))
                                    .unwrap_or_default()
                            ))
                            .size(11.5)
                            .color(palette.text_muted),
                        );
                        if let Some(nav) = fund.latest_nav {
                            ui.label(
                                RichText::new(format!(
                                    "最新净值 {:.4}{}",
                                    nav,
                                    fund.nav_date
                                        .as_ref()
                                        .map(|date| format!(" · {date}"))
                                        .unwrap_or_default()
                                ))
                                .size(11.5)
                                .color(palette.text_secondary),
                            );
                        }
                    });
                    ui.add_space(8.0);
                    widgets::field_label(ui, palette, "归属分类");
                    let previous_allocation = form.allocation.clone();
                    egui::ComboBox::from_id_salt("add_fund_category")
                        .selected_text(if form.allocation.is_empty() {
                            "选择分类".to_owned()
                        } else {
                            allocation_label(&form.allocation).to_owned()
                        })
                        .show_ui(ui, |ui| {
                            for key in ALLOCATION_KEYS {
                                ui.selectable_value(
                                    &mut form.allocation,
                                    key.to_owned(),
                                    allocation_label(key),
                                );
                            }
                        });
                    if previous_allocation != form.allocation {
                        form.category_touched = true;
                        if let Some(plan) = form.plan.as_mut() {
                            plan.category = form.allocation.clone();
                        }
                    }
                    ui.add_space(8.0);
                    widgets::field_label(ui, palette, "接下来要添加");
                    ui.horizontal(|ui| {
                        for (key, label) in [("plan", "设置定投计划"), ("opening", "添加期初持仓")]
                        {
                            if ui.selectable_label(form.action == key, label).clicked() {
                                form.action = key.to_owned();
                            }
                        }
                    });
                    widgets::field_hint(
                        ui,
                        palette,
                        if form.action == "plan" {
                            "到期按公布净值自动记账；之后也可以再补记期初持仓。"
                        } else {
                            "按平台分别登记已有份额和成本；之后也可以再创建定投计划。"
                        },
                    );
                    ui.add_space(4.0);
                    if form.action == "plan" {
                        if let Some(plan) = form.plan.as_mut() {
                            plan.category = form.allocation.clone();
                            plan_fields(ui, palette, plan);
                        }
                    } else if let Some(opening) = form.opening.as_mut() {
                        opening_fields(ui, palette, opening, None);
                    }
                }
                if !form.error.is_empty() {
                    ui.add_space(6.0);
                    widgets::field_error(ui, palette, &form.error);
                }
            });
        let (cancel_clicked, submit_clicked) = form_actions(
            ui,
            palette,
            busy,
            if form.resolving {
                "查询中…"
            } else {
                submit_label
            },
        );
        cancel = cancel_clicked;
        submit = submit_clicked;
    });

    if cancel && app.action_pending.is_none() {
        app.add_fund_form = None;
        return;
    }
    if resolve {
        app.add_fund_form = Some(form.clone());
        app.start_resolve_fund(ctx);
        return;
    }
    if submit {
        let Some(fund) = form.resolved.clone() else {
            form.error = "请先查询并确认基金".to_owned();
            app.add_fund_form = Some(form);
            return;
        };
        if form.allocation.is_empty() {
            form.error = "请选择归属分类".to_owned();
            app.add_fund_form = Some(form);
            return;
        }
        match form.submission() {
            Ok(submission) => {
                let code = fund.code.clone();
                let category = form.allocation.clone();
                let current_category = fund.allocation_key.clone();
                let tab = if form.action == "plan" {
                    DetailTab::Plans
                } else {
                    DetailTab::Transactions
                };
                form.error.clear();
                app.add_fund_form = Some(form);
                app.start_add_fund_action(ctx, code, category, current_category, tab, submission);
                return;
            }
            Err(error) => form.error = error,
        }
    }
    app.add_fund_form = Some(form);
}

fn plan_fields(ui: &mut Ui, palette: Palette, form: &mut PlanFormState) {
    widgets::field_label(ui, palette, "每期金额");
    ui.add(
        egui::TextEdit::singleline(&mut form.amount)
            .hint_text("1000")
            .desired_width(160.0),
    );
    ui.add_space(4.0);
    widgets::field_label(ui, palette, "频率");
    ui.horizontal(|ui| {
        for (key, label) in [("daily", "每日"), ("weekly", "每周"), ("monthly", "每月")] {
            if ui.selectable_label(form.frequency == key, label).clicked() {
                form.frequency = key.to_owned();
            }
        }
    });
    if form.frequency == "weekly" {
        widgets::field_label(ui, palette, "星期几");
        egui::ComboBox::from_id_salt("plan_weekday")
            .selected_text(format!("周{}", weekday_name(form.weekday)))
            .show_ui(ui, |ui| {
                for day in 1..=5 {
                    ui.selectable_value(&mut form.weekday, day, format!("周{}", weekday_name(day)));
                }
            });
    }
    if form.frequency == "monthly" {
        widgets::field_label(ui, palette, "每月日期");
        egui::ComboBox::from_id_salt("plan_day")
            .selected_text(format!("{} 日", form.day_of_month))
            .show_ui(ui, |ui| {
                for day in 1..=28 {
                    ui.selectable_value(&mut form.day_of_month, day, format!("{day} 日"));
                }
            });
    }
    ui.horizontal(|ui| {
        ui.vertical(|ui| {
            widgets::field_label(ui, palette, "开始日期");
            ui.add(
                egui::TextEdit::singleline(&mut form.start_date)
                    .hint_text("YYYY-MM-DD")
                    .desired_width(150.0),
            );
        });
        ui.vertical(|ui| {
            widgets::field_label(ui, palette, "结束日期");
            ui.add(
                egui::TextEdit::singleline(&mut form.end_date)
                    .hint_text("可留空")
                    .desired_width(150.0),
            );
        });
    });
    ui.add_space(4.0);
    ui.checkbox(&mut form.enabled, "启用计划");
    ui.checkbox(&mut form.auto_execute, "自动生成买入记录");
    ui.add_space(4.0);
    widgets::field_label(ui, palette, "平台（可选）");
    ui.add(
        egui::TextEdit::singleline(&mut form.platform)
            .hint_text("支付宝 / 天天基金 / 券商")
            .desired_width(f32::INFINITY),
    );
    widgets::field_label(ui, palette, "备注（可选）");
    ui.add(
        egui::TextEdit::singleline(&mut form.note)
            .hint_text("策略备注")
            .desired_width(f32::INFINITY),
    );
}

fn draw_opening_rows(
    ui: &mut Ui,
    palette: Palette,
    form: &mut OpeningFormState,
    remove_row: &mut Option<usize>,
) {
    let row_count = form.rows.len();
    for (index, row) in form.rows.iter_mut().enumerate() {
        widgets::soft_frame(palette).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.strong(format!("第 {} 笔", index + 1));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if row_count > 1 && widgets::danger_button(ui, palette, "移除").clicked() {
                        *remove_row = Some(index);
                    }
                });
            });
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "持有份额");
                    ui.add(
                        egui::TextEdit::singleline(&mut row.shares)
                            .hint_text("100")
                            .desired_width(130.0),
                    );
                });
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "持仓成本");
                    ui.add(
                        egui::TextEdit::singleline(&mut row.cost_basis)
                            .hint_text("1000")
                            .desired_width(130.0),
                    );
                });
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "平台");
                    ui.add(
                        egui::TextEdit::singleline(&mut row.platform)
                            .hint_text("可留空")
                            .desired_width(130.0),
                    );
                });
            });
            widgets::field_label(ui, palette, "备注");
            ui.add(
                egui::TextEdit::singleline(&mut row.note)
                    .hint_text("可留空")
                    .desired_width(f32::INFINITY),
            );
        });
        ui.add_space(4.0);
    }
}

fn opening_fields(
    ui: &mut Ui,
    palette: Palette,
    form: &mut OpeningFormState,
    max_height: Option<f32>,
) {
    let mut remove_row = None;
    if let Some(max_height) = max_height {
        egui::ScrollArea::vertical()
            .id_salt("opening_entries")
            .max_height(max_height)
            .show(ui, |ui| {
                draw_opening_rows(ui, palette, form, &mut remove_row);
            });
    } else {
        draw_opening_rows(ui, palette, form, &mut remove_row);
    }
    if let Some(index) = remove_row {
        form.rows.remove(index);
    }
    if form.rows.len() < 20 && widgets::secondary_button(ui, palette, "添加一笔").clicked() {
        form.rows.push(Default::default());
    }
}

fn render_plan(app: &mut App, ctx: &Context, palette: Palette) {
    let Some(mut form) = app.plan_form.clone() else {
        return;
    };
    let busy = app.action_pending.is_some();
    let mut cancel = false;
    let mut submit = false;
    modal_frame(ctx, "plan_modal", palette, 540.0, |ui| {
        form_header(
            ui,
            palette,
            if form.editing_id.is_some() {
                "编辑定投计划"
            } else {
                "新建定投计划"
            },
            if form.editing_id.is_some() {
                "修改后只影响之后的执行，历史记录和已生成的交易保持不变。"
            } else {
                "按固定金额和频率到期自动记账；实际扣款仍在基金平台完成。"
            },
        );
        ui.label(
            RichText::new(format!("{}  {}", form.fund_name, form.fund_code))
                .size(12.5)
                .color(palette.text_secondary),
        );
        ui.add_space(6.0);
        plan_fields(ui, palette, &mut form);
        if let Some(plan) = form.editing_id.and_then(|id| {
            app.dashboard
                .as_ref()?
                .plans
                .iter()
                .find(|plan| plan.id == id)
        }) {
            widgets::field_hint(
                ui,
                palette,
                &format!(
                    "已执行 {} 期 · 累计投入 {} · 份额待确认 {} 期",
                    plan.history_summary.executed_count,
                    crate::format::format_money(plan.history_summary.invested_amount),
                    plan.history_summary.confirming_count
                ),
            );
        }
        if !form.error.is_empty() {
            ui.add_space(6.0);
            widgets::field_error(ui, palette, &form.error);
        }
        let (cancel_clicked, submit_clicked) = form_actions(
            ui,
            palette,
            busy,
            if form.editing_id.is_some() {
                "保存修改"
            } else {
                "创建计划"
            },
        );
        cancel = cancel_clicked;
        submit = submit_clicked;
    });
    if cancel && app.action_pending.is_none() {
        app.plan_form = None;
        return;
    }
    if submit {
        match form.input_json() {
            Ok(input) => {
                let code = form.fund_code.clone();
                let category = form.category.clone();
                let editing_id = form.editing_id;
                app.plan_form = Some(form);
                if let Some(id) = editing_id {
                    app.start_action(
                        ctx,
                        ActionKind::UpdatePlan { code, category },
                        "fund.plan.update",
                        json!({ "id": id, "plan": input }),
                    );
                } else {
                    app.start_action(
                        ctx,
                        ActionKind::CreatePlan { code, category },
                        "fund.plan.create",
                        input,
                    );
                }
                return;
            }
            Err(error) => form.error = error,
        }
    }
    app.plan_form = Some(form);
}

fn render_manual(app: &mut App, ctx: &Context, palette: Palette) {
    let Some(mut form) = app.manual_form.clone() else {
        return;
    };
    let busy = app.action_pending.is_some();
    let mut cancel = false;
    let mut submit = false;
    modal_frame(ctx, "manual_modal", palette, 520.0, |ui| {
        form_header(
            ui,
            palette,
            "补录交易",
            "交易日期之后没有已公布净值时，会顺延到下一可用净值日。",
        );
        ui.label(
            RichText::new(format!("{}  {}", form.fund_name, form.fund_code))
                .size(12.5)
                .color(palette.text_secondary),
        );
        ui.add_space(6.0);
        widgets::field_label(ui, palette, "方向");
        ui.horizontal(|ui| {
            for (value, label) in [("buy", "买入"), ("sell", "卖出")] {
                if ui.selectable_label(form.kind == value, label).clicked() {
                    form.kind = value.to_owned();
                }
            }
        });
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                widgets::field_label(ui, palette, "交易日期");
                ui.add(
                    egui::TextEdit::singleline(&mut form.date)
                        .hint_text("YYYY-MM-DD")
                        .desired_width(150.0),
                );
            });
            ui.vertical(|ui| {
                widgets::field_label(
                    ui,
                    palette,
                    if form.kind == "buy" {
                        "买入金额"
                    } else {
                        "卖出份额"
                    },
                );
                ui.add(
                    egui::TextEdit::singleline(&mut form.amount)
                        .hint_text(if form.kind == "buy" { "1000" } else { "100" })
                        .desired_width(150.0),
                );
            });
            ui.vertical(|ui| {
                widgets::field_label(ui, palette, "手续费");
                ui.add(
                    egui::TextEdit::singleline(&mut form.fee)
                        .hint_text("0")
                        .desired_width(100.0),
                );
            });
        });
        widgets::field_label(ui, palette, "平台（可选）");
        ui.add(
            egui::TextEdit::singleline(&mut form.platform)
                .hint_text("支付宝 / 天天基金 / 券商")
                .desired_width(f32::INFINITY),
        );
        widgets::field_label(ui, palette, "备注（可选）");
        ui.add(
            egui::TextEdit::singleline(&mut form.note)
                .hint_text("交易备注")
                .desired_width(f32::INFINITY),
        );
        widgets::field_hint(
            ui,
            palette,
            "买入金额为投入现金总额（含手续费）；卖出数量为份额。",
        );
        if !form.error.is_empty() {
            ui.add_space(6.0);
            widgets::field_error(ui, palette, &form.error);
        }
        let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, "保存交易");
        cancel = cancel_clicked;
        submit = submit_clicked;
    });
    if cancel && app.action_pending.is_none() {
        app.manual_form = None;
        return;
    }
    if submit {
        match form.input_json() {
            Ok(input) => {
                let code = form.fund_code.clone();
                app.manual_form = Some(form);
                app.start_action(
                    ctx,
                    ActionKind::AddTransaction { code },
                    "fund.transaction.add",
                    input,
                );
                return;
            }
            Err(error) => form.error = error,
        }
    }
    app.manual_form = Some(form);
}

fn render_opening(app: &mut App, ctx: &Context, palette: Palette) {
    let Some(mut form) = app.opening_form.clone() else {
        return;
    };
    let busy = app.action_pending.is_some();
    let mut cancel = false;
    let mut submit = false;
    modal_frame(ctx, "opening_modal", palette, 600.0, |ui| {
        form_header(
            ui,
            palette,
            "添加期初持仓",
            "每笔按平台分别登记持有份额和该笔持仓成本；当前市值按最新净值计算。",
        );
        ui.label(
            RichText::new(format!("{}  {}", form.fund_name, form.fund_code))
                .size(12.5)
                .color(palette.text_secondary),
        );
        ui.add_space(6.0);
        opening_fields(ui, palette, &mut form, Some(280.0));
        if !form.error.is_empty() {
            ui.add_space(6.0);
            widgets::field_error(ui, palette, &form.error);
        }
        let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, "保存期初持仓");
        cancel = cancel_clicked;
        submit = submit_clicked;
    });
    if cancel && app.action_pending.is_none() {
        app.opening_form = None;
        return;
    }
    if submit {
        match form.input_json() {
            Ok(input) => {
                let code = form.fund_code.clone();
                app.opening_form = Some(form);
                app.start_action(
                    ctx,
                    ActionKind::CreateOpening { code },
                    "fund.opening.createMany",
                    input,
                );
                return;
            }
            Err(error) => form.error = error,
        }
    }
    app.opening_form = Some(form);
}

fn render_confirm(app: &mut App, ctx: &Context, palette: Palette) {
    let Some(confirm) = app.confirm.clone() else {
        return;
    };
    let mut cancel = false;
    let mut submit = false;
    let busy = app.action_pending.is_some();
    modal_frame(ctx, "confirm_modal", palette, 460.0, |ui| {
        form_header(ui, palette, &confirm.title, &confirm.description);
        let (cancel_clicked, submit_clicked) =
            form_actions(ui, palette, busy, &confirm.confirm_label);
        cancel = cancel_clicked;
        submit = submit_clicked;
    });
    if cancel && app.action_pending.is_none() {
        app.confirm = None;
        return;
    }
    if submit {
        let action = confirm.action;
        match action {
            ConfirmAction::DeletePlan { id, code, category } => app.start_action(
                ctx,
                ActionKind::DeletePlan { code, category },
                "fund.plan.delete",
                json!({ "id": id }),
            ),
            ConfirmAction::ResetPlan { id, code, category } => app.start_action(
                ctx,
                ActionKind::ResetPlan { code, category },
                "fund.plan.reset",
                json!({ "id": id }),
            ),
            ConfirmAction::DeleteTransaction { id, code } => app.start_action(
                ctx,
                ActionKind::DeleteTransaction { code },
                "fund.transaction.delete",
                json!({ "id": id }),
            ),
        }
    }
}

fn render_logout_confirm(app: &mut App, ctx: &Context, palette: Palette) {
    if !app.logout_confirm {
        return;
    }
    let busy = app.logout_busy;
    let mut cancel = false;
    let mut submit = false;
    modal_frame(ctx, "logout_modal", palette, 420.0, |ui| {
        form_header(
            ui,
            palette,
            "退出当前账户",
            "退出后需要重新输入访问口令，未保存的界面状态不会保留。",
        );
        let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, "退出");
        cancel = cancel_clicked;
        submit = submit_clicked;
    });
    if cancel && !busy {
        app.logout_confirm = false;
    }
    if submit {
        app.start_logout(ctx);
    }
}

pub fn weekday_name(weekday: i64) -> &'static str {
    match weekday {
        1 => "一",
        2 => "二",
        3 => "三",
        4 => "四",
        5 => "五",
        6 => "六",
        _ => "日",
    }
}
