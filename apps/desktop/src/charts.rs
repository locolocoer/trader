use crate::theme::Palette;
use eframe::egui::{self, Color32, Ui};
use egui_plot::{HLine, Line, Plot, PlotPoints};

pub struct ChartSeries {
    pub name: String,
    pub color: Color32,
    pub points: Vec<[f64; 2]>,
}

pub fn line_chart(
    ui: &mut Ui,
    palette: Palette,
    id: &str,
    height: f32,
    series: &[ChartSeries],
    reference: Option<(&str, f64, Color32)>,
    empty_text: &str,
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
    Plot::new(id)
        .height(height)
        .allow_scroll(false)
        .allow_drag(false)
        .allow_zoom(false)
        .allow_boxed_zoom(false)
        .show_grid([false, true])
        .show(ui, |plot_ui| {
            for line in legend_series {
                if line.points.len() < 2 {
                    continue;
                }
                plot_ui.line(
                    Line::new(line.name.clone(), PlotPoints::new(line.points.clone()))
                        .color(line.color)
                        .width(2.0),
                );
            }
            if let Some((name, value, color)) = reference {
                plot_ui.hline(HLine::new(name, value).color(color).width(1.0));
            }
        });
}
