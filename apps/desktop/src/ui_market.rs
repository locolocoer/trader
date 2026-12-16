use crate::app::App;
use crate::charts::{line_chart, ChartSeries};
use crate::format::{format_datetime, format_number, format_percent_points};
use crate::models::IndicatorExplanation;
use crate::theme::Palette;
use crate::widgets;
use eframe::egui::{self, Align, Color32, CursorIcon, Layout, RichText, Sense, Stroke, Ui, Vec2};

const ASSETS: [(&str, &str, bool); 6] = [
    ("csi300", "沪深300", true),
    ("nasdaq", "纳指100", true),
    ("sp500", "标普500", true),
    ("dividend", "标普红利低波50", true),
    ("vix", "标普500波动率", false),
    ("vxn", "纳指100波动率", false),
];

const RANGES: [(&str, &str, usize); 7] = [
    ("1m", "1个月", 22),
    ("3m", "3个月", 66),
    ("1y", "1年", 250),
    ("3y", "3年", 750),
    ("5y", "5年", 1250),
    ("10y", "10年", 2500),
    ("all", "全部", usize::MAX),
];

pub fn render(app: &mut App, ui: &mut Ui, palette: Palette) {
    let context = ui.ctx().clone();
    widgets::page_header(
        ui,
        palette,
        "MARKET",
        "行情走势",
        "指数、ETF 与波动率走势；日内行情和日线历史只用于观察，不构成交易建议。",
        |ui| {
            if widgets::secondary_button(ui, palette, "手动刷新").clicked() {
                app.refresh_market(&context);
            }
        },
    );
    if let Some(error) = &app.market.quotes_error {
        widgets::banner(ui, palette, &format!("部分行情获取失败：{error}"), true);
        ui.add_space(8.0);
    }

    let quotes = app.market.quotes.clone();
    if let Some(quotes) = quotes {
        ui.horizontal_wrapped(|ui| {
            for (key, quote) in &quotes.quotes {
                if !quote.price.is_finite() {
                    continue;
                }
                let chartable = matches!(key.as_str(), "csi300" | "nasdaq" | "sp500" | "dividend");
                let active = app.market.asset == *key;
                if quote_button(ui, palette, quote, active, chartable) && chartable {
                    app.set_market_asset(&context, key);
                }
            }
        });
        ui.add_space(12.0);
    }

    let current_asset = app.market.asset.clone();
    let current_mode = app.market.mode.clone();
    let can_intraday = ASSETS
        .iter()
        .find(|(key, _, _)| *key == current_asset)
        .map(|(_, _, intraday)| *intraday)
        .unwrap_or(false);
    let history = app.market.history.clone();
    let intraday = app.market.intraday.clone();
    let indicators = app.market.indicators.clone();
    let explanation = app.market.explanation.clone();

    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.horizontal_wrapped(|ui| {
            for (key, label, _) in ASSETS {
                if ui
                    .selectable_label(app.market.asset == key, label)
                    .clicked()
                {
                    app.set_market_asset(&context, key);
                }
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if current_mode == "daily" {
                    let mut show_ma = app.market.show_ma;
                    if ui.checkbox(&mut show_ma, "均线").changed() {
                        app.set_market_show_ma(show_ma);
                    }
                } else {
                    ui.label(
                        RichText::new("每 15 秒刷新")
                            .size(11.0)
                            .color(palette.text_muted),
                    );
                }
                if current_mode == "daily" {
                    let mut selected = app.market.range.clone();
                    egui::ComboBox::from_id_salt("market_range")
                        .selected_text(
                            RANGES
                                .iter()
                                .find(|(key, _, _)| *key == selected)
                                .map(|(_, label, _)| *label)
                                .unwrap_or("1年"),
                        )
                        .width(90.0)
                        .show_ui(ui, |ui| {
                            for (key, label, _) in RANGES {
                                ui.selectable_value(&mut selected, key.to_owned(), label);
                            }
                        });
                    if selected != app.market.range {
                        app.set_market_range(&selected);
                    }
                }
                for (mode, label) in [("daily", "日线"), ("intraday", "日内")] {
                    let enabled = mode != "intraday" || can_intraday;
                    if ui
                        .add_enabled(
                            enabled,
                            egui::Button::new(label)
                                .selected(current_mode == mode)
                                .fill(if current_mode == mode {
                                    palette.accent_soft
                                } else {
                                    palette.panel_soft
                                })
                                .stroke(if current_mode == mode {
                                    Stroke::new(1.0, palette.accent_border)
                                } else {
                                    Stroke::new(1.0, palette.border)
                                }),
                        )
                        .clicked()
                    {
                        app.set_market_mode(&context, mode);
                    }
                }
            });
        });
        ui.add_space(10.0);
        let meta = ASSETS
            .iter()
            .find(|(key, _, _)| *key == current_asset)
            .copied()
            .unwrap_or(("nasdaq", "纳指100", true));
        let price = if current_mode == "intraday" {
            intraday
                .as_ref()
                .map(|payload| payload.price)
                .unwrap_or(0.0)
        } else {
            history.as_ref().map(|payload| payload.price).unwrap_or(0.0)
        };
        let change = if current_mode == "intraday" {
            intraday
                .as_ref()
                .map(|payload| payload.change_percent)
                .unwrap_or(0.0)
        } else {
            history
                .as_ref()
                .map(|payload| payload.change_percent)
                .unwrap_or(0.0)
        };
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(
                    RichText::new(meta.1)
                        .size(19.0)
                        .strong()
                        .color(palette.text),
                );
                let source = if current_mode == "intraday" {
                    intraday
                        .as_ref()
                        .map(|payload| payload.source.as_str())
                        .unwrap_or("")
                } else {
                    history
                        .as_ref()
                        .map(|payload| payload.source.as_str())
                        .unwrap_or("")
                };
                ui.label(
                    RichText::new(if current_mode == "intraday" {
                        "日内分时".to_owned()
                    } else {
                        format!("日线历史 · {source}")
                    })
                    .size(11.0)
                    .color(palette.text_muted),
                );
            });
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.vertical(|ui| {
                    ui.label(
                        RichText::new(format!("{price:.2}"))
                            .size(24.0)
                            .strong()
                            .color(palette.text),
                    );
                    ui.label(
                        RichText::new(format_percent_points(change))
                            .size(12.0)
                            .color(palette.tone(change)),
                    );
                });
            });
        });
        ui.add_space(8.0);
        if app.market.loading && history.is_none() && intraday.is_none() {
            widgets::banner(ui, palette, "正在加载行情…", false);
        }
        if let Some(error) = &app.market.error {
            widgets::banner(ui, palette, error, true);
        }
        if current_mode == "daily" {
            if let Some(history) = &history {
                ui.horizontal_wrapped(|ui| {
                    widgets::stat_card(
                        ui,
                        palette,
                        "最新",
                        &format_number(history.price, 2),
                        &history.quote_time,
                        None,
                    );
                    widgets::stat_card(
                        ui,
                        palette,
                        "近一年",
                        &format_percent_points(history.return1y),
                        "涨跌幅",
                        Some(palette.tone(history.return1y)),
                    );
                    widgets::stat_card(
                        ui,
                        palette,
                        "回撤",
                        &format_percent_points(history.drawdown),
                        "从阶段高点",
                        Some(palette.negative),
                    );
                    widgets::stat_card(
                        ui,
                        palette,
                        "年线偏离",
                        &format_percent_points(history.ma200_deviation),
                        "相对 200 日均线",
                        Some(palette.tone(history.ma200_deviation)),
                    );
                    widgets::stat_card(
                        ui,
                        palette,
                        "近一年区间",
                        &format!("{:.2} — {:.2}", history.year_low, history.year_high),
                        "低 / 高",
                        None,
                    );
                });
                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    chart_legend(ui, palette, palette.accent, "价格");
                    if app.market.show_ma {
                        chart_legend(ui, palette, palette.warning, "MA20");
                        chart_legend(ui, palette, Color32::from_rgb(0xa7, 0x8b, 0xfa), "MA50");
                    }
                });
                let range = RANGES
                    .iter()
                    .find(|(key, _, _)| *key == app.market.range)
                    .copied()
                    .unwrap_or(("1y", "1年", 250));
                let start = indicators.len().saturating_sub(range.2);
                let sliced = &indicators[start..];
                let mut series = vec![ChartSeries {
                    name: "价格".to_owned(),
                    color: palette.accent,
                    points: sliced
                        .iter()
                        .enumerate()
                        .map(|(index, point)| [index as f64, point.value])
                        .collect(),
                }];
                if app.market.show_ma {
                    series.push(ChartSeries {
                        name: "MA20".to_owned(),
                        color: palette.warning,
                        points: sliced
                            .iter()
                            .enumerate()
                            .filter_map(|(index, point)| {
                                point.ma20.map(|value| [index as f64, value])
                            })
                            .collect(),
                    });
                    series.push(ChartSeries {
                        name: "MA50".to_owned(),
                        color: Color32::from_rgb(0xa7, 0x8b, 0xfa),
                        points: sliced
                            .iter()
                            .enumerate()
                            .filter_map(|(index, point)| {
                                point.ma50.map(|value| [index as f64, value])
                            })
                            .collect(),
                    });
                }
                line_chart(
                    ui,
                    palette,
                    "market_daily_chart",
                    320.0,
                    &series,
                    None,
                    "行情数据不足，暂时无法绘制走势。",
                );
                indicator_strip(ui, palette, sliced.last(), explanation.as_ref());
                ui.label(
                    RichText::new(format!(
                        "行情时间 {} · 最新数据 {} · 来源：{}",
                        format_datetime(Some(&history.fetched_at)),
                        history
                            .history
                            .last()
                            .map(|point| point.date.as_str())
                            .unwrap_or("—"),
                        history.source
                    ))
                    .size(10.5)
                    .color(palette.text_muted),
                );
            } else if app.market.loading {
                ui.add_space(20.0);
                ui.vertical_centered(|ui| {
                    ui.spinner();
                });
            }
        } else if let Some(intraday) = &intraday {
            ui.horizontal_wrapped(|ui| {
                widgets::stat_card(
                    ui,
                    palette,
                    "最新",
                    &format_number(intraday.price, 2),
                    &intraday.quote_time,
                    None,
                );
                widgets::stat_card(
                    ui,
                    palette,
                    "昨收",
                    &format_number(intraday.previous_close, 2),
                    "日内涨跌基准",
                    None,
                );
                widgets::stat_card(
                    ui,
                    palette,
                    "日内涨跌",
                    &format_percent_points(intraday.change_percent),
                    "相对昨收",
                    Some(palette.tone(intraday.change_percent)),
                );
                widgets::stat_card(
                    ui,
                    palette,
                    "最新数据点",
                    intraday
                        .intraday
                        .last()
                        .map(|point| point.date.as_str())
                        .unwrap_or("—"),
                    &intraday.source,
                    None,
                );
            });
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                chart_legend(ui, palette, palette.accent, "价格");
                chart_legend(ui, palette, palette.text_muted, "昨收");
            });
            let series = [ChartSeries {
                name: "价格".to_owned(),
                color: palette.accent,
                points: intraday
                    .intraday
                    .iter()
                    .enumerate()
                    .map(|(index, point)| [index as f64, point.value])
                    .collect(),
            }];
            line_chart(
                ui,
                palette,
                "market_intraday_chart",
                320.0,
                &series,
                Some(("昨收", intraday.previous_close, palette.text_muted)),
                "日内数据不足，暂时无法绘制分时。",
            );
            ui.label(
                RichText::new(format!(
                    "行情时间 {} · 来源：{}",
                    format_datetime(Some(&intraday.fetched_at)),
                    intraday.source
                ))
                .size(10.5)
                .color(palette.text_muted),
            );
        } else if app.market.loading {
            ui.add_space(20.0);
            ui.vertical_centered(|ui| {
                ui.spinner();
            });
        }
    });
}

fn quote_button(
    ui: &mut Ui,
    palette: Palette,
    quote: &crate::models::MarketQuote,
    active: bool,
    clickable: bool,
) -> bool {
    let width = 176.0;
    let (rect, response) = ui.allocate_exact_size(Vec2::new(width, 86.0), Sense::click());
    let response = if clickable {
        response.on_hover_cursor(CursorIcon::PointingHand)
    } else {
        response
    };
    let painter = ui.painter_at(rect);
    let fill = if active {
        palette.accent_soft
    } else if response.hovered() && clickable {
        palette.panel_hover
    } else {
        palette.panel
    };
    painter.rect_filled(rect, egui::CornerRadius::same(11), fill);
    painter.rect_stroke(
        rect,
        egui::CornerRadius::same(11),
        Stroke::new(
            1.0,
            if active {
                palette.accent_border
            } else {
                palette.border
            },
        ),
        egui::StrokeKind::Inside,
    );
    painter.text(
        egui::pos2(rect.left() + 12.0, rect.top() + 9.0),
        egui::Align2::LEFT_TOP,
        &quote.label,
        egui::FontId::proportional(11.5),
        palette.text_secondary,
    );
    painter.text(
        egui::pos2(rect.left() + 12.0, rect.top() + 26.0),
        egui::Align2::LEFT_TOP,
        format!("{:.2}", quote.price),
        egui::FontId::proportional(19.0),
        palette.text,
    );
    painter.text(
        egui::pos2(rect.left() + 12.0, rect.top() + 53.0),
        egui::Align2::LEFT_TOP,
        format_percent_points(quote.change_percent),
        egui::FontId::proportional(11.5),
        palette.tone(quote.change_percent),
    );
    painter.text(
        egui::pos2(rect.left() + 12.0, rect.bottom() - 9.0),
        egui::Align2::LEFT_BOTTOM,
        format!(
            "{} · {}",
            if quote.stale { "缓存" } else { "实时" },
            quote.source
        ),
        egui::FontId::proportional(9.5),
        palette.text_muted,
    );
    response.clicked() && clickable
}

fn chart_legend(ui: &mut Ui, palette: Palette, color: Color32, label: &str) {
    ui.horizontal(|ui| {
        let (rect, _) = ui.allocate_exact_size(Vec2::new(14.0, 2.0), Sense::hover());
        ui.painter()
            .rect_filled(rect, egui::CornerRadius::ZERO, color);
        ui.label(
            RichText::new(label)
                .size(10.5)
                .color(palette.text_secondary),
        );
    });
}

fn indicator_strip(
    ui: &mut Ui,
    palette: Palette,
    latest: Option<&crate::models::IndicatorPoint>,
    explanation: Option<&IndicatorExplanation>,
) {
    ui.horizontal_wrapped(|ui| {
        if let Some(point) = latest {
            for (label, value) in [
                ("MA20", point.ma20),
                ("MA50", point.ma50),
                ("MA200", point.ma200),
                ("RSI14", point.rsi14),
                ("MACD", point.macd),
            ] {
                widgets::pill(
                    ui,
                    format!(
                        "{label} {}",
                        value
                            .map(|value| format!("{value:.2}"))
                            .unwrap_or_else(|| "—".to_owned())
                    ),
                    palette.panel_soft,
                    palette.text_secondary,
                );
            }
        }
        if let Some(explanation) = explanation {
            widgets::pill(
                ui,
                format!(
                    "{} · {} · {}",
                    explanation.trend, explanation.rsi, explanation.momentum
                ),
                palette.panel_soft,
                palette.text_secondary,
            );
        }
    });
    ui.add_space(5.0);
}
