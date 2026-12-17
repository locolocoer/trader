use crate::theme::Palette;
use eframe::egui::{self, Color32, FontId, TextStyle, Ui};
use egui_plot::{GridMark, HLine, Line, LineStyle, Plot, PlotPoints};

pub struct ChartSeries {
    pub name: String,
    pub color: Color32,
    pub points: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Copy)]
pub enum AxisValueFormat {
    PerformanceProfit,
    PerformanceReturn,
    MarketPrice,
}

fn format_axis_value(value: f64, format: AxisValueFormat) -> String {
    match format {
        AxisValueFormat::PerformanceProfit => {
            if value.abs() >= 10_000.0 {
                format!("{:.1}万", value / 10_000.0)
            } else {
                format!("{value:.0}")
            }
        }
        AxisValueFormat::PerformanceReturn => format!("{:.1}%", value * 100.0),
        AxisValueFormat::MarketPrice => {
            if value >= 1_000.0 {
                format!("{value:.0}")
            } else {
                format!("{value:.2}")
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub fn line_chart(
    ui: &mut Ui,
    palette: Palette,
    id: &str,
    height: f32,
    series: &[ChartSeries],
    reference: Option<(&str, f64, Color32)>,
    empty_text: &str,
    x_labels: Option<&[String]>,
    y_format: AxisValueFormat,
) {
    let has_points = series.iter().any(|line| line.points.len() >= 2);
    if !has_points {
        ui.add_space(18.0);
        ui.vertical_centered(|ui| {
            ui.add(
                egui::Label::new(
                    egui::RichText::new(empty_text)
                        .size(12.0)
                        .color(palette.text_muted),
                )
                .wrap(),
            );
        });
        ui.add_space(18.0);
        return;
    }
    let legend_series: Vec<&ChartSeries> = series.iter().collect();
    let mut plot = Plot::new(id)
        .height(height)
        .show_background(false)
        .show_crosshair(false)
        .allow_scroll(false)
        .allow_drag(false)
        .allow_zoom(false)
        .allow_boxed_zoom(false)
        .show_grid([false, true])
        .grid_color(palette.chart_grid);
    if let Some(labels) = x_labels.filter(|labels| !labels.is_empty()) {
        let labels_for_ticks = labels.to_vec();
        plot = plot.x_grid_spacer(move |_| {
            if labels_for_ticks.len() < 2 {
                return Vec::new();
            }
            let step = ((labels_for_ticks.len() as f64) / 6.0).ceil().max(1.0) as usize;
            (0..labels_for_ticks.len())
                .step_by(step)
                .map(|index| GridMark {
                    value: index as f64,
                    step_size: step as f64,
                })
                .collect()
        });
        let labels_for_formatter = labels.to_vec();
        let label_count = labels_for_formatter.len();
        plot = plot.x_axis_formatter(move |mark, _| {
            if label_count == 0 {
                return String::new();
            }
            let index = mark.value.round().clamp(0.0, (label_count - 1) as f64) as usize;
            labels_for_formatter.get(index).cloned().unwrap_or_default()
        });
    }
    plot = plot
        .y_grid_spacer(move |input| {
            let (min, max) = input.bounds;
            if !min.is_finite() || !max.is_finite() || max <= min {
                return Vec::new();
            }
            let step = (max - min) / 4.0;
            (0..5)
                .map(|index| GridMark {
                    value: min + step * index as f64,
                    step_size: step,
                })
                .collect()
        })
        .y_axis_formatter(move |mark, _| format_axis_value(mark.value, y_format));
    ui.scope(|ui| {
        ui.visuals_mut().override_text_color = Some(palette.text_muted);
        ui.style_mut()
            .text_styles
            .insert(TextStyle::Body, FontId::proportional(11.5));
        plot.show(ui, |plot_ui| {
            for line in legend_series {
                if line.points.len() < 2 {
                    continue;
                }
                plot_ui.line(
                    Line::new(line.name.clone(), PlotPoints::new(line.points.clone()))
                        .color(line.color)
                        .width(1.8),
                );
            }
            if let Some((name, value, color)) = reference {
                plot_ui.hline(
                    HLine::new(name, value)
                        .color(color)
                        .width(1.0)
                        .style(LineStyle::Dashed { length: 5.0 }),
                );
            }
        });
    });
}
