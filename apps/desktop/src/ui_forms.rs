use crate::app::{ActionKind, App, DetailTab};
use crate::forms::{ConfirmAction, OpeningFormState, PlanFormState};
use crate::models::{allocation_label, FundInfo, ALLOCATION_KEYS};
use crate::theme::{Palette, RichTextExt};
use crate::widgets;
use eframe::egui::{self, Context, RichText, Ui, Vec2};
use serde_json::json;

fn modal_frame(
    ctx: &Context,
    id: &str,
    palette: Palette,
    width: f32,
    content: impl FnOnce(&mut Ui),
) {
    let frame = widgets::modal_frame(palette);
    egui::Modal::new(egui::Id::unique(id))
        .backdrop_color(palette.backdrop)
        .frame(frame)
        .show(ctx, |ui| {
            ui.set_width(width);
            content(ui);
        });
}

fn drawer_frame(
    ctx: &Context,
    id: &str,
    palette: Palette,
    title: &str,
    subtitle: &str,
    body: impl FnOnce(&mut Ui),
    footer: impl FnOnce(&mut Ui),
) -> bool {
    let screen_height = ctx.content_rect().height();
    let area = egui::Area::new(egui::Id::unique(format!("{id}_drawer")))
        .kind(egui::UiKind::Modal)
        .anchor(egui::Align2::RIGHT_TOP, egui::Vec2::ZERO)
        .order(egui::Order::Foreground);
    let frame = egui::Frame::NONE
        .fill(palette.panel)
        .stroke(egui::Stroke::new(1.0, palette.border_strong))
        .inner_margin(egui::Margin::symmetric(22, 0))
        .shadow(egui::epaint::Shadow {
            offset: [-24, 0],
            blur: 60,
            spread: 0,
            color: palette.shadow_modal,
        });
    let mut close_clicked = false;
    let screen_rect = ctx.content_rect();
    let overlay_rect = egui::Rect::from_min_max(
        egui::pos2(screen_rect.left() + 232.0, screen_rect.top()),
        screen_rect.max,
    );
    egui::Area::new(egui::Id::unique(format!("{id}_drawer_overlay")))
        .order(egui::Order::Middle)
        .fixed_pos(overlay_rect.min)
        .interactable(false)
        .show(ctx, |ui| {
            let (rect, _) = ui.allocate_exact_size(overlay_rect.size(), egui::Sense::hover());
            ui.painter().rect_filled(rect, 0.0, palette.backdrop);
        });
    let modal = egui::Modal::new(egui::Id::unique(id))
        .area(area)
        .backdrop_color(egui::Color32::TRANSPARENT)
        .frame(frame)
        .show(ctx, |ui| {
            ui.set_width(540.0 - 44.0);
            ui.set_min_height(screen_height);
            ui.set_max_height(screen_height);
            ui.spacing_mut().item_spacing.y = 0.0;
            ui.add_space(20.0);
            ui.horizontal(|ui| {
                let text_width = (ui.available_width() - 40.0).max(160.0);
                ui.allocate_ui_with_layout(
                    Vec2::new(text_width, 0.0),
                    egui::Layout::top_down(egui::Align::Min),
                    |ui| {
                        ui.set_min_width(text_width);
                        ui.label(
                            RichText::new(title)
                                .size(19.0)
                                .semibold()
                                .color(palette.text),
                        );
                        ui.add_space(4.0);
                        ui.add(
                            egui::Label::new(
                                RichText::new(subtitle)
                                    .size(12.5)
                                    .color(palette.text_secondary)
                                    .line_height(Some(21.0)),
                            )
                            .wrap(),
                        );
                    },
                );
                ui.add_space(8.0);
                if widgets::ghost_icon_button(ui, palette, "×", 32.0, 20.0).clicked() {
                    close_clicked = true;
                }
            });
            ui.add_space(14.0);
            ui.separator();
            ui.add_space(18.0);
            let body_height = (screen_height - ui.cursor().top() - 80.0).max(160.0);
            let body_width = ui.available_width();
            let (body_rect, _) =
                ui.allocate_exact_size(Vec2::new(body_width, body_height), egui::Sense::hover());
            let mut body_ui = ui.new_child(
                egui::UiBuilder::new()
                    .max_rect(body_rect)
                    .layout(egui::Layout::top_down(egui::Align::Min)),
            );
            egui::ScrollArea::vertical()
                .id_salt(format!("{id}_drawer_body"))
                .max_height(body_height)
                .show(&mut body_ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.spacing_mut().item_spacing.y = 8.0;
                    body(ui);
                });
            ui.add_space(4.0);
            ui.separator();
            ui.add_space(4.0);
            footer(ui);
            ui.add_space(18.0);
        });
    if modal.backdrop_response.clicked() {
        close_clicked = true;
    }
    close_clicked
}

fn form_header(ui: &mut Ui, palette: Palette, title: &str, subtitle: &str) {
    ui.label(
        RichText::new(title)
            .size(19.0)
            .semibold()
            .color(palette.text),
    );
    ui.add_space(4.0);
    widgets::field_hint(ui, palette, subtitle);
    ui.add_space(10.0);
    ui.separator();
    ui.add_space(10.0);
}

fn section_heading(ui: &mut Ui, palette: Palette, title: &str, subtitle: &str) {
    ui.horizontal(|ui| {
        ui.label(
            RichText::new(title)
                .size(14.0)
                .semibold()
                .color(palette.text),
        );
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.label(RichText::new(subtitle).size(12.0).color(palette.text_muted));
        });
    });
}

fn fund_summary(ui: &mut Ui, palette: Palette, fund: &FundInfo) {
    egui::Frame::NONE
        .fill(palette.accent_soft)
        .stroke(egui::Stroke::new(1.0, palette.accent_border))
        .corner_radius(egui::CornerRadius::same(10))
        .inner_margin(egui::Margin::symmetric(13, 11))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(
                        RichText::new(&fund.name)
                            .size(14.0)
                            .semibold()
                            .color(palette.text),
                    );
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
                        .size(12.0)
                        .color(palette.text_secondary),
                    );
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.vertical(|ui| {
                        if let Some(nav) = fund.latest_nav {
                            ui.label(
                                RichText::new(format!("{nav:.4}"))
                                    .size(14.0)
                                    .semibold()
                                    .color(palette.text),
                            );
                        }
                        if let Some(date) = fund.nav_date.as_deref() {
                            ui.label(RichText::new(date).size(11.5).color(palette.text_muted));
                        }
                    });
                });
            });
        });
}

fn allocation_option_label(key: &str) -> String {
    match crate::models::allocation_target(key) {
        Some(target) => format!("{}（目标 {target:.0}%）", allocation_label(key)),
        None => allocation_label(key).to_owned(),
    }
}

fn form_actions(ui: &mut Ui, palette: Palette, busy: bool, confirm_label: &str) -> (bool, bool) {
    ui.add_space(10.0);
    ui.horizontal(|ui| {
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let submit = ui.add_enabled(
                !busy,
                egui::Button::new(
                    RichText::new(confirm_label)
                        .size(13.0)
                        .semibold()
                        .color(egui::Color32::WHITE),
                )
                .fill(palette.accent_strong)
                .stroke(egui::Stroke::NONE)
                .corner_radius(egui::CornerRadius::same(9))
                .min_size(Vec2::new(92.0, 38.0)),
            );
            let cancel = widgets::secondary_button(ui, palette, "取消");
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
    let confirm_label = if form.resolving {
        "查询中…"
    } else {
        submit_label
    };
    let close = drawer_frame(
        ctx,
        "add_fund_modal",
        palette,
        "添加基金",
        "识别基金后，选择设置定投计划或添加期初持仓；这样基金才会出现在账本里。",
        |ui| {
            section_heading(
                ui,
                palette,
                "基金",
                "输入 6 位代码后识别，或直接提交时自动识别",
            );
            widgets::field_label(ui, palette, "基金代码");
            let code_response = ui
                .horizontal(|ui| {
                    let width = (ui.available_width() - 104.0).max(120.0);
                    let response = widgets::text_input(ui, &mut form.code, "例如 040046", width);
                    if widgets::secondary_button(ui, palette, "识别基金").clicked() {
                        resolve = true;
                    }
                    response
                })
                .inner;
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
            if form.resolving {
                ui.horizontal(|ui| {
                    ui.spinner();
                    ui.label(
                        RichText::new("正在识别…")
                            .size(12.5)
                            .color(palette.text_secondary),
                    );
                });
            }
            if let Some(fund) = &form.resolved {
                ui.add_space(8.0);
                fund_summary(ui, palette, fund);
                ui.add_space(8.0);
                widgets::field_label(ui, palette, "归属分类");
                let previous_allocation = form.allocation.clone();
                egui::ComboBox::from_id_salt("add_fund_category")
                    .selected_text(if form.allocation.is_empty() {
                        "选择分类".to_owned()
                    } else {
                        allocation_option_label(&form.allocation)
                    })
                    .width(ui.available_width())
                    .show_ui(ui, |ui| {
                        for key in ALLOCATION_KEYS {
                            ui.selectable_value(
                                &mut form.allocation,
                                key.to_owned(),
                                allocation_option_label(key),
                            );
                        }
                    });
                if previous_allocation != form.allocation {
                    form.category_touched = true;
                    if let Some(plan) = form.plan.as_mut() {
                        plan.category = form.allocation.clone();
                    }
                }
                widgets::field_hint(ui, palette, "基金在“资产配置”里会出现在这个分类下面。");
                ui.add_space(8.0);
                widgets::field_label(ui, palette, "接下来要添加");
                widgets::segmented(
                    ui,
                    palette,
                    "add_fund_action",
                    &[
                        ("plan".to_owned(), "设置定投计划"),
                        ("opening".to_owned(), "添加期初持仓"),
                    ],
                    &mut form.action,
                    true,
                );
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
                    section_heading(ui, palette, "定投设置", "到期自动生成买入记录");
                    if let Some(plan) = form.plan.as_mut() {
                        plan.category = form.allocation.clone();
                        plan_fields(ui, palette, plan);
                    }
                } else if let Some(opening) = form.opening.as_mut() {
                    section_heading(ui, palette, "期初持仓", "按平台分别登记，可添加多笔");
                    opening_fields(ui, palette, opening, None);
                }
            }
            if !form.error.is_empty() {
                ui.add_space(6.0);
                widgets::field_error(ui, palette, &form.error);
            }
        },
        |ui| {
            let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, confirm_label);
            cancel = cancel_clicked;
            submit = submit_clicked;
        },
    );
    cancel |= close;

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
    ui.columns(2, |columns| {
        widgets::field_label(&mut columns[0], palette, "每期金额");
        widgets::text_input(&mut columns[0], &mut form.amount, "1000", f32::INFINITY);
        widgets::field_label(&mut columns[1], palette, "频率");
        widgets::segmented(
            &mut columns[1],
            palette,
            "plan_frequency",
            &[
                ("daily".to_owned(), "每日"),
                ("weekly".to_owned(), "每周"),
                ("monthly".to_owned(), "每月"),
            ],
            &mut form.frequency,
            true,
        );
    });
    ui.add_space(2.0);
    ui.columns(2, |columns| {
        if form.frequency == "weekly" {
            widgets::field_label(&mut columns[0], palette, "每周执行日");
            egui::ComboBox::from_id_salt("plan_weekday")
                .selected_text(format!("周{}", weekday_name(form.weekday)))
                .width(columns[0].available_width())
                .show_ui(&mut columns[0], |ui| {
                    for day in 1..=5 {
                        ui.selectable_value(
                            &mut form.weekday,
                            day,
                            format!("周{}", weekday_name(day)),
                        );
                    }
                });
        } else if form.frequency == "monthly" {
            widgets::field_label(&mut columns[0], palette, "每月执行日");
            egui::ComboBox::from_id_salt("plan_day")
                .selected_text(format!("{} 日", form.day_of_month))
                .width(columns[0].available_width())
                .show_ui(&mut columns[0], |ui| {
                    for day in 1..=28 {
                        ui.selectable_value(&mut form.day_of_month, day, format!("{day} 日"));
                    }
                });
        } else {
            widgets::field_label(&mut columns[0], palette, "开始日期");
            widgets::text_input(
                &mut columns[0],
                &mut form.start_date,
                "YYYY-MM-DD",
                f32::INFINITY,
            );
            widgets::field_hint(
                &mut columns[0],
                palette,
                "可以早于今天；开启“到期自动生成买入”后，保存时会按历史净值补记已到期期次的份额。",
            );
        }
        if form.frequency != "daily" {
            widgets::field_label(&mut columns[1], palette, "开始日期");
            widgets::text_input(
                &mut columns[1],
                &mut form.start_date,
                "YYYY-MM-DD",
                f32::INFINITY,
            );
            widgets::field_hint(
                &mut columns[1],
                palette,
                "可以早于今天；开启“到期自动生成买入”后，保存时会按历史净值补记已到期期次的份额。",
            );
        }
    });
    ui.add_space(4.0);
    egui::CollapsingHeader::new(
        RichText::new("更多选项：结束日期、平台、备注")
            .size(12.5)
            .color(palette.text_secondary),
    )
    .id_salt("plan_more_options")
    .default_open(false)
    .show(ui, |ui| {
        ui.columns(2, |columns| {
            widgets::field_label(&mut columns[0], palette, "结束日期（可选）");
            widgets::text_input(&mut columns[0], &mut form.end_date, "可留空", f32::INFINITY);
            widgets::field_label(&mut columns[1], palette, "平台（可选）");
            widgets::text_input(
                &mut columns[1],
                &mut form.platform,
                "支付宝 / 天天基金 / 券商",
                f32::INFINITY,
            );
        });
        widgets::field_label(ui, palette, "备注（可选）");
        widgets::text_input(ui, &mut form.note, "策略备注", f32::INFINITY);
    });
    ui.add_space(4.0);
    ui.horizontal_wrapped(|ui| {
        widgets::toggle(ui, palette, &mut form.auto_execute, "到期自动生成买入");
        widgets::toggle(ui, palette, &mut form.enabled, "启用计划");
    });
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
                ui.label(
                    RichText::new(format!("第 {} 笔", index + 1))
                        .size(12.5)
                        .semibold()
                        .color(palette.text),
                );
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if row_count > 1 && widgets::small_danger_button(ui, palette, "移除").clicked()
                    {
                        *remove_row = Some(index);
                    }
                });
            });
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "持有份额");
                    widgets::text_input(ui, &mut row.shares, "100", 130.0);
                });
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "持仓成本");
                    widgets::text_input(ui, &mut row.cost_basis, "1000", 130.0);
                });
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "平台");
                    widgets::text_input(ui, &mut row.platform, "可留空", 130.0);
                });
            });
            widgets::field_label(ui, palette, "备注");
            widgets::text_input(ui, &mut row.note, "可留空", f32::INFINITY);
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
    let title = if form.editing_id.is_some() {
        "编辑定投计划"
    } else {
        "新建定投计划"
    };
    let subtitle = if form.editing_id.is_some() {
        "修改后只影响之后的执行，历史记录和已生成的交易保持不变。"
    } else {
        "按固定金额和频率到期自动记账；实际扣款仍在基金平台完成。"
    };
    let confirm_label = if form.editing_id.is_some() {
        "保存修改"
    } else {
        "创建计划"
    };
    let fund = app
        .dashboard
        .as_ref()
        .and_then(|dashboard| {
            dashboard
                .funds
                .iter()
                .find(|fund| fund.code == form.fund_code)
        })
        .cloned();
    let close = drawer_frame(
        ctx,
        "plan_modal",
        palette,
        title,
        subtitle,
        |ui| {
            if let Some(fund) = &fund {
                section_heading(ui, palette, "基金", "当前基金");
                fund_summary(ui, palette, fund);
            } else {
                ui.label(
                    RichText::new(format!("{}  {}", form.fund_name, form.fund_code))
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            }
            ui.add_space(8.0);
            widgets::field_label(ui, palette, "归属分类");
            egui::ComboBox::from_id_salt("plan_category")
                .selected_text(allocation_option_label(&form.category))
                .width(ui.available_width())
                .show_ui(ui, |ui| {
                    for key in ALLOCATION_KEYS {
                        ui.selectable_value(
                            &mut form.category,
                            key.to_owned(),
                            allocation_option_label(key),
                        );
                    }
                });
            widgets::field_hint(ui, palette, "基金在“资产配置”里会出现在这个分类下面。");
            ui.add_space(4.0);
            section_heading(ui, palette, "定投设置", "到期自动生成买入记录");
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
        },
        |ui| {
            let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, confirm_label);
            cancel = cancel_clicked;
            submit = submit_clicked;
        },
    );
    cancel |= close;
    if cancel && app.action_pending.is_none() {
        app.plan_form = None;
        return;
    }
    if submit {
        match form.input_json() {
            Ok(input) => {
                let code = form.fund_code.clone();
                let category = form.category.clone();
                let current_category = fund
                    .as_ref()
                    .map(|fund| fund.allocation_key.clone())
                    .unwrap_or_else(|| category.clone());
                let editing_id = form.editing_id;
                app.plan_form = Some(form);
                if let Some(id) = editing_id {
                    app.start_plan_action(
                        ctx,
                        code,
                        category,
                        current_category,
                        Some(id),
                        "fund.plan.update",
                        json!({ "id": id, "plan": input }),
                    );
                } else {
                    app.start_plan_action(
                        ctx,
                        code,
                        category,
                        current_category,
                        None,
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
    let fund = app
        .dashboard
        .as_ref()
        .and_then(|dashboard| {
            dashboard
                .funds
                .iter()
                .find(|fund| fund.code == form.fund_code)
        })
        .cloned();
    let close = drawer_frame(
        ctx,
        "manual_modal",
        palette,
        "补录交易",
        "交易日期之后没有已公布净值时，会顺延到下一可用净值日。",
        |ui| {
            if let Some(fund) = &fund {
                section_heading(ui, palette, "基金", "当前基金");
                fund_summary(ui, palette, fund);
            } else {
                ui.label(
                    RichText::new(format!("{}  {}", form.fund_name, form.fund_code))
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            }
            ui.add_space(4.0);
            widgets::field_label(ui, palette, "方向");
            widgets::segmented(
                ui,
                palette,
                "manual_kind",
                &[("buy".to_owned(), "买入"), ("sell".to_owned(), "卖出")],
                &mut form.kind,
                false,
            );
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "交易日期");
                    widgets::text_input(ui, &mut form.date, "YYYY-MM-DD", 150.0);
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
                    widgets::text_input(
                        ui,
                        &mut form.amount,
                        if form.kind == "buy" { "1000" } else { "100" },
                        150.0,
                    );
                });
                ui.vertical(|ui| {
                    widgets::field_label(ui, palette, "手续费");
                    widgets::text_input(ui, &mut form.fee, "0", 100.0);
                });
            });
            widgets::field_label(ui, palette, "平台（可选）");
            widgets::text_input(
                ui,
                &mut form.platform,
                "支付宝 / 天天基金 / 券商",
                f32::INFINITY,
            );
            widgets::field_label(ui, palette, "备注（可选）");
            widgets::text_input(ui, &mut form.note, "交易备注", f32::INFINITY);
            widgets::field_hint(
                ui,
                palette,
                "买入金额为投入现金总额（含手续费）；卖出数量为份额。",
            );
            if !form.error.is_empty() {
                ui.add_space(6.0);
                widgets::field_error(ui, palette, &form.error);
            }
        },
        |ui| {
            let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, "保存交易");
            cancel = cancel_clicked;
            submit = submit_clicked;
        },
    );
    cancel |= close;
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
    let fund = app
        .dashboard
        .as_ref()
        .and_then(|dashboard| {
            dashboard
                .funds
                .iter()
                .find(|fund| fund.code == form.fund_code)
        })
        .cloned();
    let close = drawer_frame(
        ctx,
        "opening_modal",
        palette,
        "添加期初持仓",
        "每笔按平台分别登记持有份额和该笔持仓成本；当前市值按最新净值计算。",
        |ui| {
            if let Some(fund) = &fund {
                section_heading(ui, palette, "基金", "当前基金");
                fund_summary(ui, palette, fund);
            } else {
                ui.label(
                    RichText::new(format!("{}  {}", form.fund_name, form.fund_code))
                        .size(12.5)
                        .color(palette.text_secondary),
                );
            }
            ui.add_space(4.0);
            opening_fields(ui, palette, &mut form, None);
            if !form.error.is_empty() {
                ui.add_space(6.0);
                widgets::field_error(ui, palette, &form.error);
            }
        },
        |ui| {
            let (cancel_clicked, submit_clicked) = form_actions(ui, palette, busy, "保存期初持仓");
            cancel = cancel_clicked;
            submit = submit_clicked;
        },
    );
    cancel |= close;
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
