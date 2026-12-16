#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod app;
mod charts;
mod config;
mod format;
mod forms;
mod indicators;
mod models;
mod theme;
mod ui_allocation;
mod ui_forms;
mod ui_market;
mod ui_performance;
mod ui_settings;
mod update;
mod widgets;

fn main() -> eframe::Result {
    let icon = eframe::icon_data::from_png_bytes(include_bytes!("../assets/icon.png")).ok();
    let mut viewport = eframe::egui::ViewportBuilder::default()
        .with_inner_size([1320.0, 860.0])
        .with_min_inner_size([1000.0, 660.0])
        .with_title("多资产定投监控台");
    if let Some(icon) = icon {
        viewport = viewport.with_icon(icon);
    }
    let options = eframe::NativeOptions {
        viewport,
        ..Default::default()
    };
    eframe::run_native(
        "多资产定投监控台",
        options,
        Box::new(|cc| Ok(Box::new(app::App::new(cc)))),
    )
}
