use crate::app::{App, ProfitMetric};
use crate::charts::{line_chart, AxisValueFormat, ChartSeries};
use crate::format::{format_chart_date_hyphen, format_percent, format_signed_money};
use crate::models::{FundPerformancePoint, FundPerformanceSeries};
use crate::theme::{Palette, RichTextExt};
use crate::widgets;
use eframe::egui::{self, Align, Layout, RichText, Ui, Vec2};

pub fn render(app: &mut App, ui: &mut Ui, palette: Palette) {
    let context = ui.ctx().clone();
    let Some(data) = app.dashboard.clone() else {
        widgets::page_header(
            ui,
            palette,
            "PERFORMANCE",
            "收益分析",
            "查看全部基金的总收益和总收益曲线，也可以切换任意一只基金查看它自己的收益和曲线。",
            |_ui| {},
        );
        if app.loading_data {
            widgets::empty_panel(ui, palette, "正在计算收益…", "正在读取基金账本与净值历史。");
        } else if let Some(error) = &app.data_error {
            widgets::banner(ui, palette, &format!("收益数据加载失败：{error}"), true);
            ui.add_space(8.0);
            if widgets::secondary_button(ui, palette, "重试").clicked() {
                app.start_refresh(&context);
            }
        } else {
            widgets::empty_panel(
                ui,
                palette,
                "还没有基金账户",
                "先添加基金、补记期初持仓或设置定投。",
            );
        }
        return;
    };

    widgets::page_header(
        ui,
        palette,
        "PERFORMANCE",
        "收益分析",
        "查看全部基金的总收益和总收益曲线，也可以切换任意一只基金查看它自己的收益和曲线。",
        |_ui| {},
    );
    if let Some(error) = &app.data_error {
        widgets::banner(ui, palette, &format!("收益数据刷新失败：{error}"), true);
        ui.add_space(8.0);
    }

    let fund_rows = sorted_funds(&data);
    if fund_rows.is_empty() {
        widgets::empty_panel(
            ui,
            palette,
            "还没有基金账户",
            "先添加基金、补记期初持仓或设置定投。",
        );
        return;
    }
    let selected_code = if fund_rows
        .iter()
        .any(|row| row.fund.code == app.selected_fund)
    {
        app.selected_fund.clone()
    } else {
        fund_rows[0].fund.code.clone()
    };

    let latest_points: Vec<&FundPerformancePoint> = fund_rows
        .iter()
        .filter_map(|row| row.performance.and_then(|series| series.points.last()))
        .collect();
    let daily_values: Vec<f64> = latest_points
        .iter()
        .filter_map(|point| point.daily_profit)
        .collect();
    let daily_total = (!daily_values.is_empty()).then(|| daily_values.iter().sum::<f64>());
    let daily_dates: Vec<&str> = {
        let mut dates: Vec<&str> = latest_points
            .iter()
            .filter(|point| point.daily_profit.is_some())
            .map(|point| point.date.as_str())
            .collect();
        dates.sort_unstable();
        dates.dedup();
        dates
    };
    let daily_note_text = match daily_dates.len() {
        0 => "暂无可用收益记录".to_owned(),
        1 => format!("净值日 {}", daily_dates[0]),
        _ => "按各基金最新净值日合计".to_owned(),
    };

    performance_panel(
        ui,
        palette,
        &data.performance,
        "总收益曲线",
        &format!("全部基金合并 · 截至 {}", data.as_of),
        Some(data.total.total_return),
        Some(daily_total),
        &daily_note_text,
        &mut app.total_metric,
        false,
        270.0,
    );
    ui.add_space(16.0);

    ui.horizontal_top(|ui| {
        ui.allocate_ui_with_layout(
            Vec2::new(330.0, 680.0),
            Layout::top_down(Align::Min),
            |ui| {
                widgets::card_frame(palette).show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        ui.label(
                            RichText::new("各基金收益")
                                .size(15.0)
                                .semibold()
                                .color(palette.text),
                        );
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            ui.label(
                                RichText::new(format!("{} 只 · 按累计收益率排序", fund_rows.len()))
                                    .size(12.0)
                                    .color(palette.text_muted),
                            );
                        });
                    });
                    ui.add_space(4.0);
                    egui::ScrollArea::vertical()
                        .id_salt("performance_fund_list")
                        .max_height(620.0)
                        .show(ui, |ui| {
                            for row in &fund_rows {
                                let active = row.fund.code == selected_code;
                                let position = row.position;
                                let has_position = position
                                    .map(|position| position.total_buy_cost > 0.0)
                                    .unwrap_or(false);
                                let latest =
                                    row.performance.and_then(|series| series.points.last());
                                let value = if has_position {
                                    position
                                        .map(|position| format_percent(position.total_return))
                                        .unwrap_or_else(|| "—".to_owned())
                                } else {
                                    "—".to_owned()
                                };
                                let change = if has_position {
                                    position
                                        .map(|position| format_signed_money(position.total_pnl))
                                        .unwrap_or_else(|| "—".to_owned())
                                } else {
                                    "暂无持仓".to_owned()
                                };
                                let change_color = if has_position {
                                    position
                                        .map(|position| palette.tone(position.total_pnl))
                                        .unwrap_or(palette.text_muted)
                                } else {
                                    palette.text_muted
                                };
                                let today = latest
                                    .and_then(|point| point.daily_profit)
                                    .map(|value| format!("今日 {}", format_signed_money(value)))
                                    .unwrap_or_else(|| "今日 —".to_owned());
                                let today_color = latest
                                    .and_then(|point| point.daily_profit)
                                    .map(|value| palette.tone(value))
                                    .unwrap_or(palette.text_muted);
                                if widgets::tree_fund_row(
                                    ui,
                                    palette,
                                    active,
                                    &row.fund.name,
                                    &row.fund.code,
                                    &value,
                                    &change,
                                    change_color,
                                    &today,
                                    today_color,
                                )
                                .clicked()
                                {
                                    app.select_fund(&row.fund.code, None);
                                }
                            }
                        });
                });
            },
        );
        ui.add_space(16.0);
        ui.vertical(|ui| {
            if let Some(row) = fund_rows.iter().find(|row| row.fund.code == selected_code) {
                let total_return = row.position.map(|position| position.total_return);
                let empty = FundPerformanceSeries::default();
                performance_panel(
                    ui,
                    palette,
                    row.performance.unwrap_or(&empty),
                    &row.fund.name,
                    &format!("{} · 单只基金累计收益曲线", row.fund.code),
                    total_return,
                    None,
                    "",
                    &mut app.fund_metric,
                    true,
                    220.0,
                );
            } else {
                widgets::empty_panel(
                    ui,
                    palette,
                    "从左侧选择一只基金",
                    "查看单只基金的收益曲线。",
                );
            }
        });
    });
}

struct FundRow<'a> {
    fund: &'a crate::models::FundInfo,
    position: Option<&'a crate::models::FundPosition>,
    performance: Option<&'a FundPerformanceSeries>,
}

fn sorted_funds(data: &crate::models::FundDashboard) -> Vec<FundRow<'_>> {
    let mut rows: Vec<FundRow<'_>> = data
        .funds
        .iter()
        .map(|fund| FundRow {
            fund,
            position: data
                .positions
                .iter()
                .find(|position| position.code == fund.code),
            performance: data.fund_performance.get(&fund.code),
        })
        .collect();
    rows.sort_by(|left, right| {
        let left_has = left
            .position
            .map(|position| position.total_buy_cost > 0.0)
            .unwrap_or(false);
        let right_has = right
            .position
            .map(|position| position.total_buy_cost > 0.0)
            .unwrap_or(false);
        if left_has && right_has {
            let left_return = left
                .position
                .map(|position| position.total_return)
                .unwrap_or(0.0);
            let right_return = right
                .position
                .map(|position| position.total_return)
                .unwrap_or(0.0);
            let diff = right_return.total_cmp(&left_return);
            if diff != std::cmp::Ordering::Equal {
                return diff;
            }
        }
        if left_has != right_has {
            return if left_has {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            };
        }
        left.fund.name.cmp(&right.fund.name)
    });
    rows
}

#[allow(clippy::too_many_arguments)]
fn performance_panel(
    ui: &mut Ui,
    palette: Palette,
    performance: &FundPerformanceSeries,
    title: &str,
    subtitle: &str,
    total_return_rate: Option<f64>,
    daily_profit: Option<Option<f64>>,
    daily_note: &str,
    metric: &mut ProfitMetric,
    compact: bool,
    height: f32,
) {
    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(
                    RichText::new(title)
                        .size(18.0)
                        .semibold()
                        .color(palette.text),
                );
                if !subtitle.is_empty() {
                    ui.label(RichText::new(subtitle).size(12.5).color(palette.text_muted));
                }
            });
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                widgets::segmented(
                    ui,
                    palette,
                    if compact {
                        "fund_performance_metric"
                    } else {
                        "total_performance_metric"
                    },
                    &[
                        (ProfitMetric::Profit, "收益额"),
                        (ProfitMetric::Return, "收益率"),
                    ],
                    metric,
                    false,
                );
            });
        });
        ui.add_space(12.0);

        let points: Vec<&FundPerformancePoint> = {
            let mut points: Vec<&FundPerformancePoint> = performance.points.iter().collect();
            points.sort_by(|left, right| left.date.cmp(&right.date));
            points
        };
        let last = points.last().copied();
        let cumulative_return_rate = total_return_rate
            .or_else(|| last.and_then(|point| point.cost_return))
            .unwrap_or(performance.summary.cumulative_return);
        let return_rate_basis =
            if total_return_rate.is_some() || last.and_then(|point| point.cost_return).is_some() {
                "按累计投入成本"
            } else {
                "时间加权"
            };

        ui.horizontal_wrapped(|ui| {
            if let Some(value) = daily_profit {
                widgets::stat_card(
                    ui,
                    palette,
                    "当日总收益",
                    &value
                        .map(format_signed_money)
                        .unwrap_or_else(|| "—".to_owned()),
                    daily_note,
                    value.map(|value| palette.tone(value)),
                );
            }
            widgets::stat_card(
                ui,
                palette,
                "累计收益",
                &format_signed_money(performance.summary.cumulative_profit),
                "金额",
                Some(palette.tone(performance.summary.cumulative_profit)),
            );
            widgets::stat_card(
                ui,
                palette,
                "累计收益率",
                &format_percent(cumulative_return_rate),
                return_rate_basis,
                Some(palette.tone(cumulative_return_rate)),
            );
            widgets::stat_card(
                ui,
                palette,
                "年化收益率",
                &performance
                    .summary
                    .annualized_return
                    .map(format_percent)
                    .unwrap_or_else(|| "—".to_owned()),
                "时间加权",
                performance
                    .summary
                    .annualized_return
                    .map(|value| palette.tone(value)),
            );
            widgets::stat_card(
                ui,
                palette,
                "数据截至",
                last.map(|point| point.date.as_str()).unwrap_or("—"),
                "最新收益记录日",
                None,
            );
        });
        ui.add_space(10.0);

        let mut chart_points: Vec<[f64; 2]> = Vec::new();
        let mut chart_labels: Vec<String> = Vec::new();
        match metric {
            ProfitMetric::Profit => {
                for (index, point) in points.iter().enumerate() {
                    chart_points.push([index as f64, point.cumulative_profit]);
                    chart_labels.push(format_chart_date_hyphen(&point.date));
                }
            }
            ProfitMetric::Return => {
                let mut index = 0;
                for point in &points {
                    if let Some(value) = point.cost_return {
                        chart_points.push([index as f64, value]);
                        chart_labels.push(format_chart_date_hyphen(&point.date));
                        index += 1;
                    }
                }
            }
        }
        let series = [ChartSeries {
            name: if *metric == ProfitMetric::Profit {
                "累计收益".to_owned()
            } else {
                "累计收益率".to_owned()
            },
            color: palette.chart_price,
            points: chart_points,
        }];
        let y_format = if *metric == ProfitMetric::Profit {
            AxisValueFormat::PerformanceProfit
        } else {
            AxisValueFormat::PerformanceReturn
        };
        line_chart(
            ui,
            palette,
            if compact {
                "fund_performance_chart"
            } else {
                "total_performance_chart"
            },
            height,
            &series,
            Some(("零", 0.0, palette.chart_ref)),
            "收益曲线需要至少两天的净值记录；当前数据不足。",
            Some(&chart_labels),
            y_format,
        );
        if points.len() >= 2 {
            ui.horizontal(|ui| {
                ui.label(
                    RichText::new(format!(
                        "{} 至 {}",
                        points
                            .first()
                            .map(|point| point.date.as_str())
                            .unwrap_or("—"),
                        points
                            .last()
                            .map(|point| point.date.as_str())
                            .unwrap_or("—")
                    ))
                    .size(11.5)
                    .color(palette.text_muted),
                );
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    ui.label(
                        RichText::new(format!(
                            "{} 个净值日 · {}",
                            points.len(),
                            match metric {
                                ProfitMetric::Profit => "收益额按累计收益金额",
                                ProfitMetric::Return => "收益率按累计投入成本",
                            }
                        ))
                        .size(11.5)
                        .color(palette.text_muted),
                    );
                });
            });
        }
    });
}
